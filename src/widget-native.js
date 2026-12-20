/**
 * Native widgets (docs/build/redesign-6.md section 4): a widget described in JSON from Crundi's own
 * components, drawn by each client with no frame. This module is pure (no I/O beyond reading the schema
 * once at load) and holds:
 *
 *   isNative(manifest)                      native = has "view" and does not say "complex": true
 *   lintNative(manifest, opts)              the server's check against src/widget-runtime/native-schema.json:
 *                                           { ok, native, errors: [{ at, message }], warnings, view, chipView }
 *   lintWriteAction(spec)                   the two write kinds (sqlite, file) of a manifest action
 *   writeActionPlan(spec, params)           what a write action will do with these params, checked
 *   fallbackHtml({ chip })                  the page an older client shows in its frame
 *
 * and the reference behaviour every renderer matches (the web's CrundiNative and Android's NativeBind,
 * NativeLayout and NativeGraph), held equal by scripts/fixtures/native-widgets/:
 *
 *   format(value, fmt, { now, utc, empty })          formats.json
 *   readPath / evalValue / renderTemplate / evalCond / resolveTone       bind.json
 *   widthClass / resolveResponsive / gridColumns / splitStacked / tableAsList / chartHeight / metricSize   layout.json
 *   layoutGraph(nodes, edges, direction)             graph-layout.json (D6)
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { NATIVE_WIDGETS } from './widget-native-flag.js';

export { NATIVE_WIDGETS, setNativeWidgetsForTests, NATIVE_OFF_ERROR } from './widget-native-flag.js';

const here = dirname(fileURLToPath(import.meta.url));
export const NATIVE_SCHEMA = JSON.parse(readFileSync(join(here, 'widget-runtime', 'native-schema.json'), 'utf8'));
const S = NATIVE_SCHEMA;
const COMPONENT_NAMES = Object.keys(S.components);
const CLASSES = ['narrow', 'medium', 'wide'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

// ─── Which format ───

/** A widget is native when its widget.json has "view" and does not say "complex": true. */
export function isNative(manifest) {
  return isObj(manifest) && manifest.complex !== true && has(manifest, 'view') && manifest.view != null;
}

/** A native widget this server serves: isNative, and the NATIVE_WIDGETS switch on. Off, it is treated as before 6b. */
export function servesNative(manifest) { return NATIVE_WIDGETS && isNative(manifest); }

/** A native widget this server refuses because the switch is off (widget_open, syncSource, the doc route). */
export function refusesNative(manifest) { return !NATIVE_WIDGETS && isNative(manifest); }

// ─── Formats (4.3) ───

/** Rounds half away from zero to d decimals, never giving -0. */
function roundAway(x, d = 0) {
  const p = Math.pow(10, d);
  const r = Math.sign(x) * Math.round(Math.abs(x) * p) / p;
  return r === 0 ? 0 : r;
}
function group(intDigits) { return intDigits.replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
/** x rounded to d decimals: grouped integer part; decimals kept to exactly d (fixed) or trailing zeros dropped. */
function decimal(x, d, { fixed = false, grouped = true } = {}) {
  const r = roundAway(x, d);
  let s = Math.abs(r).toFixed(d);
  let [i, f = ''] = s.split('.');
  if (!fixed) f = f.replace(/0+$/, '');
  if (grouped) i = group(i);
  return (r < 0 ? '-' : '') + i + (f ? '.' + f : '');
}
/** A number with no format: an integer as written, else at most 4 decimals with trailing zeros dropped. */
function rawNumber(v) {
  if (Number.isInteger(v) && Math.abs(v) < 1e15) return String(v === 0 ? 0 : v);
  return decimal(v, 4, { grouped: false });
}
/** A value as text with no format. */
export function toText(v, empty = '–') {
  if (v === undefined || v === null || (typeof v === 'number' && !Number.isFinite(v))) return empty;
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return rawNumber(v);
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  try { return JSON.stringify(v); } catch { return empty; }
}
function toNumber(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '' && /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(v.trim())) { const n = Number(v.trim()); return Number.isFinite(n) ? n : null; }
  return null;
}

const ISO = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?)?(Z|[+-]\d{2}:?\d{2})?$/;
/**
 * A time as epoch milliseconds: a number is epoch ms; a string is ISO 8601 (with Z or an offset; without
 * one it is read in the shown zone, a date alone being midnight there). null when it is neither.
 */
export function toTime(v, { utc = false } = {}) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  const m = ISO.exec(v.trim());
  if (!m) return null;
  const [, y, mo, d, h = '0', mi = '0', s = '0', frac = '', off] = m;
  const ms = frac ? Math.floor(Number((frac + '00').slice(0, 3))) : 0;
  const parts = [Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s), ms];
  if (parts[1] > 11 || parts[2] < 1 || parts[2] > 31 || parts[3] > 23 || parts[4] > 59 || parts[5] > 60) return null;
  if (off) {
    let t = Date.UTC(...parts);
    if (off !== 'Z') {
      const sign = off[0] === '-' ? -1 : 1;
      const o = off.slice(1).replace(':', '');
      t -= sign * (Number(o.slice(0, 2)) * 60 + Number(o.slice(2, 4))) * 60000;
    }
    return t;
  }
  return utc ? Date.UTC(...parts) : new Date(...parts).getTime();
}
function fields(t, utc) {
  const d = new Date(t);
  return utc
    ? { y: d.getUTCFullYear(), mo: d.getUTCMonth(), d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes() }
    : { y: d.getFullYear(), mo: d.getMonth(), d: d.getDate(), h: d.getHours(), mi: d.getMinutes() };
}
const pad2 = (n) => String(n).padStart(2, '0');
const dayNumber = (f) => Math.floor(Date.UTC(f.y, f.mo, f.d) / 86400000);
const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');

/**
 * Formats a value (4.3). opts: now (epoch ms, the time the view was drawn; never ticking), utc (shown in
 * UTC rather than the device's zone; the fixtures use it), empty (the text for a missing value, "–").
 * A value a number format cannot read is shown as text; a missing one is `empty`.
 */
export function format(value, fmt, { now = Date.now(), utc = false, empty = '–' } = {}) {
  if (value === undefined || value === null || value === '') return value === '' ? '' : empty;
  if (!fmt) return toText(value, empty);
  const TIME_FORMATS = ['ago', 'time', 'date', 'datetime'];
  if (TIME_FORMATS.includes(fmt)) {
    const t = toTime(value, { utc });
    if (t === null) return toText(value, empty);
    const f = fields(t, utc), n = fields(now, utc);
    const date = f.d + ' ' + MONTHS[f.mo] + (f.y !== n.y ? ' ' + f.y : '');
    const time = pad2(f.h) + ':' + pad2(f.mi);
    if (fmt === 'time') return time;
    if (fmt === 'date') return date;
    if (fmt === 'datetime') return date + ' ' + time;
    const diff = now - t, ad = Math.abs(diff);
    if (ad < 60000) return 'just now';
    if (ad < 3600000) { const k = Math.floor(ad / 60000); return diff > 0 ? plural(k, 'minute') + ' ago' : 'in ' + plural(k, 'minute'); }
    const days = dayNumber(n) - dayNumber(f);
    if (days === 0) { const k = Math.floor(ad / 3600000); return diff > 0 ? plural(k, 'hour') + ' ago' : 'in ' + plural(k, 'hour'); }
    if (days === 1) return 'yesterday';
    if (days === -1) return 'tomorrow';
    return date;
  }
  const v = toNumber(value);
  if (v === null) return toText(value, empty);
  // A minus only when what is shown is not zero: -0.001 as money is $0.00, -0.4 bytes is 0 B, -500 ms is 0:00.
  const signAt = (shown) => (v < 0 && shown > 0 ? '-' : '');
  switch (fmt) {
    case 'num': return decimal(v, 2);
    case 'int': return decimal(v, 0);
    case 'compact': {
      if (Math.abs(roundAway(v, 1)) < 1000) return decimal(v, 1);
      const units = ['', 'k', 'M', 'B', 'T'];
      let u = Math.min(4, Math.floor(Math.log10(Math.abs(v)) / 3));
      let r = roundAway(v / Math.pow(1000, u), 1);
      if (Math.abs(r) >= 1000 && u < 4) { u++; r = roundAway(v / Math.pow(1000, u), 1); }
      return decimal(r, 1) + units[u];
    }
    case 'pct': return decimal(v, 0) + '%';
    case 'pct1': return decimal(v, 1, { fixed: true }) + '%';
    case 'money': return signAt(roundAway(Math.abs(v), 2)) + '$' + decimal(Math.abs(v), 2, { fixed: true });
    case 'bytes': {
      const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
      const a = Math.abs(v);
      if (roundAway(a, 0) < 1024) return signAt(roundAway(a, 0)) + decimal(a, 0) + ' B';
      let u = Math.max(1, Math.min(5, Math.floor(Math.log(a) / Math.log(1024))));
      let r = roundAway(a / Math.pow(1024, u), 1);
      if (r >= 1024 && u < 5) { u++; r = roundAway(a / Math.pow(1024, u), 1); }
      return signAt(r) + decimal(r, 1) + ' ' + units[u];
    }
    case 'duration': {
      const s = roundAway(Math.abs(v) / 1000, 0);
      if (s === 0) return v === 0 ? '0s' : '<1s';
      let out;
      if (s < 60) out = s + 's';
      else if (s < 3600) out = Math.floor(s / 60) + 'm ' + pad2(s % 60) + 's';
      else if (s < 86400) out = Math.floor(s / 3600) + 'h ' + pad2(Math.floor(s / 60) % 60) + 'm';
      else out = Math.floor(s / 86400) + 'd ' + pad2(Math.floor(s / 3600) % 24) + 'h';
      return signAt(s) + out;
    }
    case 'clock': {
      const s = Math.floor(Math.abs(v) / 1000);
      const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, ss = s % 60;
      return signAt(s) + (h ? h + ':' + pad2(m) : String(m)) + ':' + pad2(ss);
    }
    default: return toText(value, empty);
  }
}

// ─── Binding (4.3) ───

const PATH_RE = /^[A-Za-z_$][\w$-]*(?:\.[\w$-]+|\[-?\d+\])*$/;
/** A path's parts: "a.b[0].c" → ["a", "b", 0, "c"]; null when it is not a path. */
export function parsePath(p) {
  if (typeof p !== 'string' || !PATH_RE.test(p)) return null;
  const out = [];
  const re = /([A-Za-z_$\d][\w$-]*)|\[(-?\d+)\]/g;
  let m;
  while ((m = re.exec(p))) out.push(m[2] !== undefined ? Number(m[2]) : (/^\d+$/.test(m[1]) && out.length ? Number(m[1]) : m[1]));
  return out;
}
function step(base, key) {
  if (base === undefined || base === null) return undefined;
  if (typeof key === 'number') {
    if (!Array.isArray(base)) return isObj(base) ? base[String(key)] : undefined;
    const i = key < 0 ? base.length + key : key;
    return base[i];
  }
  if (Array.isArray(base) || typeof base === 'string') {
    if (key === 'length') return base.length;
    return undefined;
  }
  if (isObj(base) && has(base, key)) return base[key];
  return undefined;
}
/**
 * Reads a path against a view's context: { data: { <source>: { value, error } }, store, storeDefaults,
 * state, row, index, now }. A store key never saved reads its default from the manifest's "store".
 */
export function readPath(p, ctx = {}) {
  const parts = parsePath(p);
  if (!parts) return undefined;
  const [root, ...rest] = parts;
  let base;
  if (root === 'now') return rest.length ? undefined : ctx.now;
  if (root === 'index') return rest.length ? undefined : ctx.index;
  if (root === 'row') base = ctx.row;
  else if (root === 'state') base = ctx.state;
  else if (root === 'store') {
    if (!rest.length) return undefined;
    const k = rest.shift();
    const store = ctx.store || {}, defs = ctx.storeDefaults || {};
    base = has(store, k) ? store[k] : has(defs, k) ? defs[k] : undefined;
    for (const key of rest) base = step(base, key);
    return base;
  } else if (root === 'error') {
    if (rest.length !== 1) return undefined;
    const data = ctx.data || {};
    const d = has(data, rest[0]) ? data[rest[0]] : undefined;
    return d && d.error ? String(d.error) : undefined;
  } else {
    const data = ctx.data || {};
    const d = has(data, root) ? data[root] : undefined;
    base = d ? d.value : undefined;
  }
  for (const key of rest) base = step(base, key);
  return base;
}
const TEMPLATE_RE = /\{\{\s*([^{}|]*?)\s*(?:\|\s*([A-Za-z0-9]*)\s*)?\}\}/g;
/** Fills a template's {{path|format}} parts as text (never markup). A missing value is "–". */
export function renderTemplate(str, ctx = {}, opts = {}) {
  const o = { now: ctx.now, utc: ctx.utc, ...opts };
  return String(str).replace(TEMPLATE_RE, (_, p, f) => format(readPath(p, ctx), f || '', o));
}
const DATE_LITERAL = /^\d{4}-\d{2}(?:-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})?)?)?$/;
/** A string that is a date or a month ("2026-12", "2026-12-19", "2026-12-19T14:00:00Z") is itself, never a path. */
export function isDateLiteral(v) { return typeof v === 'string' && DATE_LITERAL.test(v); }
/** A "value" field: a literal (a number, true or false, null, a date), a path, a template (text) or { bind }. */
export function evalValue(v, ctx = {}) {
  if (v === null || typeof v === 'number' || typeof v === 'boolean') return v;
  if (typeof v === 'string') return v.includes('{{') ? renderTemplate(v, ctx) : isDateLiteral(v) ? v : readPath(v, ctx);
  if (isObj(v) && typeof v.bind === 'string') return readPath(v.bind, ctx);
  return undefined;
}
const WHOLE_TEMPLATE_RE = /^\{\{\s*([^{}|]*?)\s*(?:\|\s*([A-Za-z0-9]*)\s*)?\}\}$/;
/**
 * A "literal" (set's value, emit's payload, run's params, a write action's values): JSON as written, with its {{ }}
 * strings filled. "–" is for display only (design system, "A missing value in an action's payload"): a string that is
 * one {{path}} alone keeps the value's type (a number stays a number) and is null when the value is missing; with a
 * format it is the formatted text, or null when missing; {{ }} inside other words fill a missing value with "".
 */
export function evalLiteral(v, ctx = {}) {
  if (typeof v === 'string') {
    if (!v.includes('{{')) return v;
    const whole = WHOLE_TEMPLATE_RE.exec(v);
    if (whole) {
      const got = readPath(whole[1], ctx);
      if (got === undefined || got === null) return null;
      return whole[2] ? format(got, whole[2], { now: ctx.now, utc: ctx.utc, empty: '' }) : got;
    }
    return renderTemplate(v, ctx, { empty: '' });
  }
  if (Array.isArray(v)) return v.map(x => evalLiteral(x, ctx));
  if (isObj(v)) { const o = {}; for (const [k, x] of Object.entries(v)) o[k] = evalLiteral(x, ctx); return o; }
  return v;
}
/** Words an action sends (a prompt's text, a command's or a line's words): {{ }} filled, a missing value as "". */
export function evalPayloadText(v, ctx = {}) {
  if (v === undefined || v === null) return '';
  return typeof v === 'string' ? (v.includes('{{') ? renderTemplate(v, ctx, { empty: '' }) : v) : toText(v, '');
}
/** A "text" field as the words shown. */
export function evalText(v, ctx = {}) {
  if (v === undefined || v === null) return '';
  if (typeof v === 'string') return v.includes('{{') ? renderTemplate(v, ctx) : v;
  if (typeof v === 'number' || typeof v === 'boolean') return toText(v);
  if (isObj(v) && typeof v.bind === 'string') return format(readPath(v.bind, ctx), v.format || '', { now: ctx.now, utc: ctx.utc, empty: v.empty !== undefined ? String(v.empty) : '–' });
  return '';
}
function isEmptyValue(x) {
  return x === undefined || x === null || x === '' || (Array.isArray(x) && !x.length) || (isObj(x) && !Object.keys(x).length);
}
/** Truthy: anything but missing, null, false, 0, NaN, "" and an empty list. */
export function truthy(x) {
  return !(x === undefined || x === null || x === false || x === 0 || x === '' || Number.isNaN(x) || (Array.isArray(x) && !x.length));
}
function same(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return a === b;
  if (a === b) return true;
  if (typeof a === 'object' && typeof b === 'object' && a && b) return JSON.stringify(a) === JSON.stringify(b);
  return false;
}
const COND_OPS = ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'in', 'empty'];
/** A condition (4.3). */
export function evalCond(c, ctx = {}) {
  if (typeof c === 'boolean') return c;
  if (typeof c === 'string') return truthy(readPath(c, ctx));
  if (!isObj(c)) return false;
  if (has(c, 'not')) return !evalCond(c.not, ctx);
  if (has(c, 'all')) return Array.isArray(c.all) && c.all.every(x => evalCond(x, ctx));
  if (has(c, 'any')) return Array.isArray(c.any) && c.any.some(x => evalCond(x, ctx));
  const x = readPath(c.path, ctx);
  const op = COND_OPS.find(k => has(c, k));
  if (!op) return truthy(x);
  const v = typeof c[op] === 'string' && c[op].includes('{{') ? renderTemplate(c[op], ctx) : c[op];
  const nx = toNumber(x), nv = toNumber(v);
  switch (op) {
    case 'eq': return same(x, v);
    case 'ne': return !same(x, v);
    case 'gt': return nx !== null && nv !== null && nx > nv;
    case 'gte': return nx !== null && nv !== null && nx >= nv;
    case 'lt': return nx !== null && nv !== null && nx < nv;
    case 'lte': return nx !== null && nv !== null && nx <= nv;
    case 'in': return Array.isArray(v) && v.some(y => same(x, y));
    case 'empty': return isEmptyValue(x) === Boolean(v);
    default: return false;
  }
}
/** A tone field: a tone, or { path, map, else } (map keys compared with the value as text). */
export function resolveTone(t, ctx = {}, fallback = 'default') {
  if (typeof t === 'string') return t;
  if (!isObj(t) || typeof t.path !== 'string') return fallback;
  const x = readPath(t.path, ctx);
  const key = x === undefined || x === null ? '' : (typeof x === 'object' ? JSON.stringify(x) : toText(x));
  if (isObj(t.map) && has(t.map, key)) return t.map[key];
  return typeof t.else === 'string' ? t.else : fallback;
}

// ─── Layout (4.2) ───

/** The width class of a container this many CSS px (dp) wide. */
export function widthClass(w) {
  return w < S.widthClasses.medium ? 'narrow' : w < S.widthClasses.wide ? 'medium' : 'wide';
}
export function isResponsive(v) {
  return isObj(v) && Object.keys(v).length > 0 && Object.keys(v).every(k => CLASSES.includes(k));
}
/** A responsive value for a class: its own, else the next wider one given, else the next narrower. */
export function resolveResponsive(v, cls) {
  if (!isResponsive(v)) return v;
  const i = CLASSES.indexOf(cls);
  for (let j = i; j < 3; j++) if (has(v, CLASSES[j])) return v[CLASSES[j]];
  for (let j = i - 1; j >= 0; j--) if (has(v, CLASSES[j])) return v[CLASSES[j]];
  return undefined;
}
/** How many columns a grid this wide has: its columns for the class, else auto-fit at least min wide. */
export function gridColumns(width, { columns, min = 140, gap = 8, count } = {}) {
  const cls = widthClass(width);
  const c = resolveResponsive(columns, cls);
  const g = resolveResponsive(gap, cls) ?? 8;
  if (typeof c === 'number') return c;
  let n = Math.max(1, Math.floor((width + g) / (min + g)));
  if (typeof count === 'number' && count > 0) n = Math.min(n, count);
  return n;
}
/** A split (or a row with stackBelow) this wide is a stack. */
export function splitStacked(width, stackBelow = 600) {
  return width < stackBelow;
}
/** A table this wide, showing this many columns, is drawn as a list. */
export function tableAsList(width, columnsShown, narrowAs = 'list') {
  return narrowAs === 'list' && widthClass(width) === 'narrow' && columnsShown > 3;
}
/** A chart's height in px: sm 96, md 140 (120 under 480), lg 220, or the figure; none given is sm under 360. */
export function chartHeight(width, height) {
  const h = resolveResponsive(height, widthClass(width));
  if (typeof h === 'number') return h;
  const k = h || (width < 360 ? 'sm' : 'md');
  return k === 'sm' ? 96 : k === 'lg' ? 220 : (width < 480 ? 120 : 140);
}
/** A metric's size: its own for the class, else sm in a narrow grid, else md. */
export function metricSize(size, { width, inGrid = false } = {}) {
  const s = resolveResponsive(size, widthClass(width));
  if (s) return s;
  return inGrid && widthClass(width) === 'narrow' ? 'sm' : 'md';
}

// ─── The graph's layout (D6) ───

/** A node's size: 120 to 180 wide by its longer line (7 a character, rounded up to 4), 40 high, 52 with a second line. */
export function graphNodeSize(n) {
  const len = (s) => [...String(s || '')].length;
  const dot = n.tone && n.tone !== 'default' ? 14 : 0;
  const w = Math.min(180, Math.max(120, Math.ceil((24 + dot + 7 * Math.max(len(n.title), len(n.sub))) / 4) * 4));
  return { w, h: n.sub ? 52 : 40 };
}
/**
 * Lays out a graph (D6): longest-path layers (back edges found by a depth-first walk in input order are
 * left out), then one barycentre pass down and one up, ties by input order; layers 48 apart, nodes 16
 * apart, each layer centred on the widest. Integer positions.
 * @returns {{ width, height, nodes: [{ id, x, y, w, h, layer }], edges: [{ from, to, label?, points: [[x, y]] }] }}
 */
export function layoutGraph(nodes, edges, direction = 'lr') {
  const LAYER_GAP = 48, NODE_GAP = 16, ELBOW = 24;
  const list = [];
  const byId = new Map();
  for (const n of nodes || []) {
    if (!n || n.id === undefined || n.id === null) continue;
    const id = String(n.id);
    if (byId.has(id)) continue;
    const node = { id, idx: list.length, ...graphNodeSize(n), layer: 0, out: [], in: [] };
    byId.set(id, node); list.push(node);
  }
  const es = [];
  for (const e of edges || []) {
    if (!e) continue;
    const a = byId.get(String(e.from)), b = byId.get(String(e.to));
    if (!a || !b || a === b) continue;
    es.push({ a, b, label: e.label, back: false });
  }
  for (const e of es) e.a.out.push(e);
  // Back edges: a depth-first walk from each node in input order, out-edges in input order.
  const mark = new Map(); // 1 on the stack, 2 done
  for (const start of list) {
    if (mark.get(start)) continue;
    const stack = [{ n: start, i: 0 }];
    mark.set(start, 1);
    while (stack.length) {
      const top = stack[stack.length - 1];
      if (top.i >= top.n.out.length) { mark.set(top.n, 2); stack.pop(); continue; }
      const e = top.n.out[top.i++];
      const m = mark.get(e.b);
      if (m === 1) e.back = true;
      else if (!m) { mark.set(e.b, 1); stack.push({ n: e.b, i: 0 }); }
    }
  }
  const dag = es.filter(e => !e.back);
  for (const e of dag) e.b.in.push(e);
  // Longest-path layers, in topological order.
  const indeg = new Map(list.map(n => [n, n.in.length]));
  const queue = list.filter(n => indeg.get(n) === 0);
  for (let qi = 0; qi < queue.length; qi++) {
    const u = queue[qi];
    for (const e of u.out) {
      if (e.back) continue;
      e.b.layer = Math.max(e.b.layer, u.layer + 1);
      indeg.set(e.b, indeg.get(e.b) - 1);
      if (indeg.get(e.b) === 0) queue.push(e.b);
    }
  }
  const layerCount = list.reduce((m, n) => Math.max(m, n.layer + 1), 0);
  const layers = Array.from({ length: layerCount }, () => []);
  for (const n of list) layers[n.layer].push(n);
  const pos = new Map();
  const setPos = (layer) => layer.forEach((n, i) => pos.set(n, i));
  layers.forEach(setPos);
  const order = (layer, neighbours) => {
    const bary = new Map(layer.map(n => {
      const ns = neighbours(n);
      return [n, ns.length ? ns.reduce((s, m) => s + pos.get(m), 0) / ns.length : pos.get(n)];
    }));
    layer.sort((x, y) => (bary.get(x) - bary.get(y)) || (x.idx - y.idx));
    setPos(layer);
  };
  for (let l = 1; l < layerCount; l++) order(layers[l], n => n.in.map(e => e.a));
  for (let l = layerCount - 2; l >= 0; l--) order(layers[l], n => n.out.filter(e => !e.back).map(e => e.b));
  // Positions.
  const lr = direction !== 'tb';
  let width = 0, height = 0;
  if (lr) {
    const spans = layers.map(L => L.reduce((s, n) => s + n.h, 0) + NODE_GAP * Math.max(0, L.length - 1));
    height = Math.max(0, ...spans);
    let x = 0;
    layers.forEach((L, l) => {
      const lw = Math.max(...L.map(n => n.w));
      let y = Math.floor((height - spans[l]) / 2);
      for (const n of L) { n.x = x + Math.floor((lw - n.w) / 2); n.y = y; y += n.h + NODE_GAP; }
      x += lw + LAYER_GAP;
    });
    width = layerCount ? x - LAYER_GAP : 0;
  } else {
    const spans = layers.map(L => L.reduce((s, n) => s + n.w, 0) + NODE_GAP * Math.max(0, L.length - 1));
    width = Math.max(0, ...spans);
    let y = 0;
    layers.forEach((L, l) => {
      const lh = Math.max(...L.map(n => n.h));
      let x = Math.floor((width - spans[l]) / 2);
      for (const n of L) { n.x = x; n.y = y + Math.floor((lh - n.h) / 2); x += n.w + NODE_GAP; }
      y += lh + LAYER_GAP;
    });
    height = layerCount ? y - LAYER_GAP : 0;
  }
  // Edges: forward ones with one elbow in the gap before the target; the rest straight.
  const route = (a, b) => {
    if (b.layer > a.layer) {
      if (lr) {
        const s = [a.x + a.w, a.y + a.h / 2], t = [b.x, b.y + b.h / 2];
        if (s[1] === t[1]) return [s, t];
        const mx = t[0] - ELBOW;
        return [s, [mx, s[1]], [mx, t[1]], t];
      }
      const s = [a.x + a.w / 2, a.y + a.h], t = [b.x + b.w / 2, b.y];
      if (s[0] === t[0]) return [s, t];
      const my = t[1] - ELBOW;
      return [s, [s[0], my], [t[0], my], t];
    }
    if (b.layer < a.layer) return route(b, a).reverse();
    if (lr) {
      const down = a.y < b.y;
      return [[a.x + a.w / 2, down ? a.y + a.h : a.y], [b.x + b.w / 2, down ? b.y : b.y + b.h]];
    }
    const right = a.x < b.x;
    return [[right ? a.x + a.w : a.x, a.y + a.h / 2], [right ? b.x : b.x + b.w, b.y + b.h / 2]];
  };
  return {
    width, height,
    nodes: list.map(n => ({ id: n.id, x: n.x, y: n.y, w: n.w, h: n.h, layer: n.layer })),
    edges: es.map(e => ({ from: e.a.id, to: e.b.id, ...(e.label !== undefined ? { label: String(e.label) } : {}), points: route(e.a, e.b) })),
  };
}

// ─── Write actions (4.5) ───

/** Splits SQL outside its quotes: { code (quotes blanked), ok, error }. */
function sqlCode(sql) {
  let out = '', q = '';
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (q) {
      if (ch === q) { if (sql[i + 1] === q && q !== ']') { i++; out += '  '; continue; } q = ''; out += ch; continue; }
      out += ' '; continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') { q = ch; out += ch; continue; }
    if (ch === '[') { q = ']'; out += ch; continue; }
    out += ch;
  }
  return q ? { ok: false, error: 'the SQL has an unclosed quote' } : { ok: true, code: out };
}
/** Checks a write action's SQL: one insert, update, delete or replace, :name parameters only. */
export function checkWriteSql(sql) {
  if (typeof sql !== 'string' || !sql.trim()) return { ok: false, error: 'a sqlite action needs "sql"' };
  if (sql.length > 4000) return { ok: false, error: 'the SQL is over 4000 characters' };
  const c = sqlCode(sql);
  if (!c.ok) return c;
  const code = c.code;
  if (/--|\/\*/.test(code)) return { ok: false, error: 'the SQL may not hold comments' };
  const semi = code.indexOf(';');
  if (semi >= 0 && code.slice(semi + 1).trim()) return { ok: false, error: 'the SQL must be one statement' };
  const first = (/^\s*([A-Za-z]+)/.exec(code) || [])[1];
  if (!first || !['insert', 'update', 'delete', 'replace'].includes(first.toLowerCase())) {
    return { ok: false, error: `the SQL must be an insert, update, delete or replace, not "${(first || code.trim().slice(0, 12)).toLowerCase()}"` };
  }
  if (/\b(attach|detach|pragma|vacuum|load_extension)\b/i.test(code)) return { ok: false, error: 'the SQL may not attach, detach, vacuum, load extensions or set pragmas' };
  if (/[?@$]\w*/.test(code.replace(/:[A-Za-z_]\w*/g, ''))) return { ok: false, error: 'name parameters as :name (no ?, @ or $ parameters)' };
  const names = [];
  for (const m of code.matchAll(/:([A-Za-z_]\w*)/g)) if (!names.includes(m[1])) names.push(m[1]);
  return { ok: true, names };
}
function checkWritePath(p) {
  if (typeof p !== 'string' || !p.trim()) return 'it needs "path"';
  const s = p.replace(/\\/g, '/');
  if (s.startsWith('/') || /^[A-Za-z]:/.test(s) || s.startsWith('~')) return 'the path must be inside the widget\'s folder (./) or its project, not absolute';
  if (s.split('/').includes('..')) return 'the path may not hold ".."';
  return '';
}
/** Checks a manifest action of a write kind (sqlite, file). Other kinds: ok. */
export function lintWriteAction(spec) {
  if (!isObj(spec)) return { ok: false, error: 'an action must be an object' };
  if (spec.kind === 'sqlite') {
    const pe = checkWritePath(spec.path); if (pe) return { ok: false, error: pe };
    const s = checkWriteSql(spec.sql);
    return s.ok ? { ok: true } : s;
  }
  if (spec.kind === 'file') {
    const pe = checkWritePath(spec.path); if (pe) return { ok: false, error: pe };
    const w = S.manifestActions.file.fields.write.values;
    if (!w.includes(spec.write)) return { ok: false, error: `"write" must be one of ${w.join(', ')}` };
    if (spec.write === 'set-json' && (typeof spec.key !== 'string' || !spec.key)) return { ok: false, error: 'a set-json write needs "key" (the key it sets; {{param}} allowed)' };
    return { ok: true };
  }
  return { ok: true };
}
const dig = (o, k) => String(k).split('.').reduce((x, key) => (x !== null && typeof x === 'object' && has(x, key) ? x[key] : undefined), o);
const fillParams = (tpl, params) => String(tpl).replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (_, k) => {
  const v = dig(params, k);
  return v === undefined || v === null ? '' : (typeof v === 'object' ? JSON.stringify(v) : String(v));
});
/**
 * What a write action does with these params, checked and bounded (64 KB a write); the caller does the
 * writing (widget-api.js, after the grant). sqlite: { sql, params } with each :name bound to its param
 * (never pasted into the SQL; objects as JSON text). file: { write, text } for an append, { write, key,
 * value } for set-json.
 */
export function writeActionPlan(spec, params = {}) {
  const lint = lintWriteAction(spec);
  if (!lint.ok) return lint;
  const p = isObj(params) ? params : {};
  const limit = S.limits.write;
  if (spec.kind === 'sqlite') {
    const { names } = checkWriteSql(spec.sql);
    const bound = {};
    for (const n of names) {
      const v = has(p, n) ? p[n] : undefined;
      bound[n] = v === undefined || v === null ? null : typeof v === 'object' ? JSON.stringify(v) : typeof v === 'boolean' ? (v ? 1 : 0) : v;
    }
    if (Buffer.byteLength(JSON.stringify(bound)) > limit) return { ok: false, error: 'the values are over 64 KB' };
    return { ok: true, kind: 'sqlite', path: spec.path, sql: spec.sql, params: bound };
  }
  if (spec.kind === 'file') {
    if (spec.write === 'set-json') {
      const key = fillParams(spec.key, p);
      if (!key) return { ok: false, error: 'the key is empty' };
      const value = has(spec, 'value') ? spec.value : has(p, 'value') ? p.value : null;
      if (Buffer.byteLength(JSON.stringify(value ?? null)) > limit) return { ok: false, error: 'the value is over 64 KB' };
      return { ok: true, kind: 'file', path: spec.path, write: 'set-json', key, value: value ?? null };
    }
    let text;
    if (spec.write === 'append-json') text = JSON.stringify(has(spec, 'value') && isObj(spec.value) ? spec.value : p);
    else text = (typeof spec.line === 'string' ? fillParams(spec.line, p) : toText(has(p, 'line') ? p.line : has(p, 'text') ? p.text : null, '')).replace(/\r\n|[\r\n\u000b\u000c\u0085\u2028\u2029]/g, ' ');
    if (Buffer.byteLength(text) + 1 > limit) return { ok: false, error: 'the line is over 64 KB' };
    return { ok: true, kind: 'file', path: spec.path, write: spec.write, text: text + '\n' };
  }
  return { ok: false, error: `"${spec.kind}" is not a write action` };
}

// ─── The page an older client shows (D3) ───

const REFRESH_SVG = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>';
/**
 * The body a client from before native widgets shows in its frame for a native widget: the kit's empty
 * state saying it needs a newer Crundi, and a chip face saying "Update Crundi". Plain markup, no script.
 */
export function fallbackHtml({ chip = false } = {}) {
  const face = '<div data-chip class="c-row" style="gap:6px;white-space:nowrap">' + REFRESH_SVG.replace(/width="20" height="20"/, 'width="13" height="13"') + '<span>Update Crundi</span></div>';
  const body = '<div class="c-empty">' + REFRESH_SVG + '<div class="c-title">This widget needs a newer Crundi</div>'
    + '<div>Update the app, or reload this page if Crundi was just updated.</div></div>';
  return chip ? face : face + body;
}

// ─── The guide's component list (4.15) ───

function fieldWords(f) {
  if (f.oneOf) return f.oneOf.map(fieldWords).join(' or ');
  switch (f.type) {
    case 'enum': return f.values.map(String).join(' | ');
    case 'number': return f.values === 'gaps' ? 'a gap: ' + S.gaps.join(', ') : Array.isArray(f.values) ? f.values.join(' | ') : Math.abs(f.min) >= 1e9 ? 'a number' : `${f.min} to ${f.max}`;
    case 'any': return 'rows';
    case 'component': return 'a component';
    case 'boolean': return 'true | false';
    case 'object': return '{ ' + Object.entries(f.fields).map(([k, x]) => k + (x.required ? '' : '?')).join(', ') + ' }';
    case 'array': return 'a list of ' + fieldWords(f.of) + (f.max ? ` (at most ${f.max})` : '');
    case 'map': return 'an object of ' + fieldWords(f.of);
    case 'components': return f.only ? f.only.join(' or ') + ' components' : 'components';
    case 'tone': return f.values.join(' | ') + ', or a tone map';
    case 'downloadFrom': return 'where from (Downloads)';
    case 'action': return 'an action or a list';
    case 'cond': return 'a condition';
    case 'bind': return 'store.<key> | state.<key>';
    case 'field': return 'a row field';
    case 'src': return f.web ? 'a file, an https address, or a value naming one' : 'a file, or a value naming one';
    default: return f.type === 'value' ? 'a value' : f.type === 'text' ? 'text' : f.type === 'path' ? 'a path' : f.type === 'id' ? 'an id' : f.type === 'format' ? 'a format' : f.type === 'icon' ? 'an icon' : f.type === 'regex' ? 'a pattern' : f.type === 'svg' ? 'the drawing' : f.type === 'color' ? '#rrggbb or a series or tone token' : f.type === 'literal' ? 'JSON' : f.type;
  }
}
/**
 * The list of components for GUIDE-native.md's {{COMPONENTS}}, made from the schema so the guide cannot
 * drift from what the lint accepts: one line per component, grouped by kind, every field with its values.
 */
export function componentsGuide() {
  const groups = [['layout', 'Layout'], ['content', 'Content'], ['chart', 'Charts'], ['diagram', 'Diagrams'], ['input', 'Inputs']];
  const out = [];
  for (const [kind, title] of groups) {
    out.push(`**${title}**`, '');
    for (const [name, c] of Object.entries(S.components)) {
      if (c.kind !== kind) continue;
      const fs = Object.entries(c.fields).map(([k, f]) => {
        const notes = [fieldWords(f)];
        if (f.default !== undefined) notes.push('default ' + f.default);
        if (f.required) notes.push('required');
        if (f.responsive) notes.push('by width');
        return `\`${k}\` (${notes.join('; ')})`;
      });
      out.push(`- \`${name}\`: ${c.doc}.${fs.length ? ' ' + fs.join(', ') + '.' : ''}`);
    }
    out.push('');
  }
  out.push('Every component also takes `id`, `show`, `hide`, `span`, `rowSpan`, `width`, `minWidth` and `label`.');
  return out.join('\n');
}

// ─── The lint (4.9) ───

const ID_RE = /^[A-Za-z][A-Za-z0-9_-]{0,39}$/;
const BIND_RE = /^(store|state)(\.[\w$-]+)+$/;
const show = (v) => { const s = JSON.stringify(v); return s === undefined ? String(v) : s.length > 60 ? s.slice(0, 57) + '…' : s; };
const listWords = (a) => a.map(String).join(', ');

function describeSpec(spec) {
  if (spec.oneOf) return spec.oneOf.map(describeSpec).join(', or ');
  switch (spec.type) {
    case 'enum': return listWords(spec.values);
    case 'number':
      if (spec.values === 'gaps') return listWords(S.gaps);
      if (Array.isArray(spec.values)) return listWords(spec.values);
      return `${spec.min} to ${spec.max}`;
    case 'boolean': return 'true or false';
    case 'bind': return 'store.<key> or state.<key>';
    case 'id': return 'a name: a letter, then letters, digits, _ or -';
    case 'components': return 'a component or a list of them';
    case 'component': return 'a component';
    default: return spec.type ? `a ${spec.type}` : 'a value';
  }
}
const withResp = (spec, text) => spec.responsive ? `${text}, or { narrow, medium, wide }` : text;

class Linter {
  constructor(manifest, opts) {
    this.m = manifest;
    this.errors = [];
    this.warnings = [];
    this.icons = opts.icons ? new Set(opts.icons) : null;
    this.sources = new Set(Object.keys(isObj(manifest.sources) ? manifest.sources : {}));
    this.actionNames = new Set(Object.keys(isObj(manifest.actions) ? manifest.actions : {}));
    this.count = 0;
    this.ids = new Map();      // id -> { at, type }
    this.refs = [];            // { want: 'input'|'table'|'chart'|'form', id, at }
    this.primaries = [];
    this.tooMany = false;
  }
  err(at, message) { this.errors.push({ at, message }); }
  warn(at, message) { this.warnings.push({ at, message }); }

  path(p, at, ctx, { inTemplate = false } = {}) {
    const parts = parsePath(p);
    if (!parts) { this.err(at, `${show(p)} is not a path (source.key.key[0], store.key, state.key, row.key)`); return; }
    const root = parts[0];
    if (root === 'row' || root === 'index') {
      if (!ctx.row) this.err(at, `"${root}" is only known inside a row template (a list, table, grid, timeline, checklist, steps or graph)`);
      if (root === 'index' && parts.length > 1) this.err(at, '"index" has no parts');
      return;
    }
    if (root === 'now') { if (parts.length > 1) this.err(at, '"now" has no parts'); return; }
    if (root === 'store' || root === 'state') { if (parts.length < 2) this.err(at, `"${root}" needs a key (${root}.<key>)`); return; }
    if (root === 'error') {
      if (parts.length !== 2) this.err(at, '"error" takes a source: error.<source>');
      else if (!this.sources.has(String(parts[1]))) this.warn(at, `"${parts[1]}" is not a declared source (it may be pushed with widget_set_data)`);
      return;
    }
    if (!this.sources.has(String(root))) this.warn(at, `"${root}" is not a declared source (it may be pushed with widget_set_data)`);
    void inTemplate;
  }
  template(s, at, ctx) {
    if (s.length > S.limits.templateLength) { this.err(at, `the text is over ${S.limits.templateLength} characters`); return; }
    const opens = (s.match(/\{\{/g) || []).length, closes = (s.match(/\}\}/g) || []).length;
    let m, n = 0;
    TEMPLATE_RE.lastIndex = 0;
    while ((m = TEMPLATE_RE.exec(s))) {
      n++;
      this.path(m[1], at, ctx, { inTemplate: true });
      if (m[2] !== undefined && m[2] !== '' && !S.formats.includes(m[2])) this.err(at, `"${m[2]}" is not a format (${listWords(S.formats)})`);
      if (m[2] === '') this.err(at, 'a "|" needs a format after it');
    }
    if (opens !== n || closes !== n) this.err(at, `${show(s)} has a {{ without its }} (write {{path}} or {{path|format}})`);
  }
  bindObject(v, at, ctx) {
    for (const k of Object.keys(v)) if (!['bind', 'format', 'empty'].includes(k)) this.err(`${at}.${k}`, `not a part of a binding (bind, format, empty)`);
    if (typeof v.bind !== 'string') { this.err(`${at}.bind`, 'a binding needs "bind": a path'); return; }
    this.path(v.bind, `${at}.bind`, ctx);
    if (v.format !== undefined && !S.formats.includes(v.format)) this.err(`${at}.format`, `${show(v.format)} is not a format (${listWords(S.formats)})`);
    if (v.empty !== undefined && typeof v.empty !== 'string') this.err(`${at}.empty`, 'the empty text must be a string');
  }
  cond(c, at, ctx, depth = 0) {
    if (depth > 8) { this.err(at, 'the condition is nested too deep'); return; }
    if (typeof c === 'boolean') return;
    if (typeof c === 'string') { this.path(c, at, ctx); return; }
    if (!isObj(c)) { this.err(at, `${show(c)} is not a condition (a path, or { path, eq | ne | gt | gte | lt | lte | in | empty }, { not }, { all }, { any })`); return; }
    if (has(c, 'not')) { if (Object.keys(c).length > 1) this.err(at, '"not" stands alone'); this.cond(c.not, `${at}.not`, ctx, depth + 1); return; }
    for (const k of ['all', 'any']) if (has(c, k)) {
      if (Object.keys(c).length > 1) this.err(at, `"${k}" stands alone`);
      if (!Array.isArray(c[k]) || !c[k].length) { this.err(`${at}.${k}`, `"${k}" takes a list of conditions`); return; }
      c[k].forEach((x, i) => this.cond(x, `${at}.${k}[${i}]`, ctx, depth + 1));
      return;
    }
    if (typeof c.path !== 'string') { this.err(at, 'a comparison needs "path"'); return; }
    this.path(c.path, `${at}.path`, ctx);
    const ops = Object.keys(c).filter(k => k !== 'path');
    if (ops.length > 1) this.err(at, `one comparison at a time (has ${ops.join(', ')}); use { all: [...] }`);
    for (const k of ops) {
      if (!COND_OPS.includes(k)) { this.err(`${at}.${k}`, `"${k}" is not a comparison (${listWords(COND_OPS)})`); continue; }
      if (typeof c[k] === 'string' && c[k].includes('{{')) this.template(c[k], `${at}.${k}`, ctx);
      if (k === 'in' && !Array.isArray(c[k])) this.err(`${at}.in`, '"in" takes a list of values');
      if (k === 'empty' && typeof c[k] !== 'boolean') this.err(`${at}.empty`, '"empty" is true or false');
      if (['gt', 'gte', 'lt', 'lte'].includes(k) && typeof c[k] !== 'number') this.err(`${at}.${k}`, `"${k}" compares with a number`);
    }
  }
  regex(v, at) {
    if (typeof v !== 'string' || v.length > 500) { this.err(at, 'a pattern is a string of at most 500 characters'); return; }
    if (/\(\?<[=!]/.test(v)) { this.err(at, 'a pattern may not look behind ((?<= or (?<!): Android and the web read patterns differently there'); return; }
    if (/\(\?<[A-Za-z]|\\k</.test(v)) { this.err(at, 'a pattern may not name groups ((?<name>)): Android and the web read them differently'); return; }
    if (/\\p\{|\\P\{|\(\?[imsx-]+\)|\\[AZzG]/.test(v)) { this.err(at, 'a pattern may only use what both clients read the same (no \\p{…}, inline flags or \\A \\Z \\z \\G)'); return; }
    try { new RegExp(v); } catch (e) { this.err(at, `the pattern does not compile: ${e.message}`); }
  }
  svg(v, at) {
    if (typeof v !== 'string') { this.err(at, 'svg is the drawing as a string'); return; }
    if (Buffer.byteLength(v) > S.limits.svgBytes) { this.err(at, 'the drawing is over 64 KB'); return; }
    const tagRe = /<\/?([A-Za-z][\w:.-]*)((?:\s+[^\s=>\/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'))?)*)\s*\/?>/g;
    // Comments are taken out only where they stand between tags: "<!--" inside an attribute's value is that value,
    // so a comment cannot swallow the markup after it (UAT 6b F152).
    let src = '', last = 0, t;
    const tok = new RegExp('<!--[\\s\\S]*?-->|' + tagRe.source, 'g');
    while ((t = tok.exec(v))) if (t[0].startsWith('<!--')) { src += v.slice(last, t.index); last = t.index + t[0].length; }
    src += v.slice(last);
    if (/<!\[CDATA\[|<!DOCTYPE|<!ENTITY|<\?/i.test(src)) { this.err(at, 'the drawing may not hold CDATA, a doctype, entities or processing instructions'); return; }
    if (!/^\s*<svg[\s>]/i.test(src)) { this.err(at, 'the drawing must start with <svg'); return; }
    const attrRe = /([^\s=>\/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g;
    const colours = new Set(S.svg.colors);
    let m, bad = 0;
    const stripped = src.replace(tagRe, '');
    if (/[<>]/.test(stripped)) this.err(at, 'the drawing has markup the reader cannot follow');
    tagRe.lastIndex = 0;
    while ((m = tagRe.exec(src)) && bad < 5) {
      if (m[0][1] === '/') continue;
      const tag = m[1];
      if (!S.svg.elements.includes(tag)) { this.err(at, `<${tag}> is not allowed in a drawing (allowed: ${listWords(S.svg.elements)})`); bad++; continue; }
      let a;
      attrRe.lastIndex = 0;
      while ((a = attrRe.exec(m[2] || '')) && bad < 5) {
        const name = a[1], val = a[2] !== undefined ? a[2] : a[3] !== undefined ? a[3] : '';
        if (/^on/i.test(name) || /href$/i.test(name) || name === 'style' || name === 'class') { this.err(at, `the attribute ${name} is not allowed in a drawing`); bad++; continue; }
        if (!S.svg.attributes.includes(name)) { this.err(at, `the attribute ${name} is not allowed in a drawing (allowed: ${listWords(S.svg.attributes)})`); bad++; continue; }
        if ((name === 'fill' || name === 'stroke') && !colours.has(val)) { this.err(at, `${name}="${val}" is not a token name (${listWords(S.svg.colors)})`); bad++; }
        if (name === 'font-size' && !S.svg.fontSizes.includes(Number(val))) { this.err(at, `font-size="${val}": text in a drawing is 12 or 13`); bad++; }
        if (/url\(|javascript:|data:/i.test(val)) { this.err(at, `the attribute ${name} may not point anywhere`); bad++; }
        if (/[<>]/.test(val)) { this.err(at, `the attribute ${name} may not hold < or >`); bad++; }
      }
    }
  }
  icon(v, at) {
    if (typeof v !== 'string' || !/^[a-z0-9-]{1,40}$/.test(v)) { this.err(at, `${show(v)} is not an icon name`); return; }
    if (this.icons && !this.icons.has(v)) this.err(at, `"${v}" is not an icon of the set (${[...this.icons].sort().join(', ')})`);
  }
  tone(v, spec, at, ctx) {
    const values = spec.values || [];
    if (typeof v === 'string') { if (!values.includes(v)) this.err(at, `${show(v)} is not a tone here (${listWords(values)})`); return; }
    if (!isObj(v) || typeof v.path !== 'string' || !isObj(v.map)) { this.err(at, `${show(v)} is not a tone (${listWords(values)}, or { path, map, else })`); return; }
    for (const k of Object.keys(v)) if (!['path', 'map', 'else'].includes(k)) this.err(`${at}.${k}`, 'not a part of a tone map (path, map, else)');
    this.path(v.path, `${at}.path`, ctx);
    for (const [k, t] of Object.entries(v.map)) if (!values.includes(t)) this.err(`${at}.map.${k}`, `${show(t)} is not a tone here (${listWords(values)})`);
    if (v.else !== undefined && !values.includes(v.else)) this.err(`${at}.else`, `${show(v.else)} is not a tone here (${listWords(values)})`);
  }
  downloadFrom(v, at, ctx) {
    if (!isObj(v)) { this.err(at, '"from" says where the file comes from: { path }, { url }, { table, as }, { chart, as }, { draw }, { file } or { data, as }'); return v; }
    const kinds = S.downloadFrom.filter(d => has(v, d.key));
    if (kinds.length !== 1) { this.err(at, `"from" takes one of ${S.downloadFrom.map(d => d.key).join(', ')}${kinds.length ? ` (has ${kinds.map(d => d.key).join(' and ')})` : ''}`); return v; }
    const d = kinds[0];
    const out = this.object(v, { type: 'object', fields: d.fields }, at, ctx);
    if (d.key === 'url' && typeof v.url === 'string' && !v.url.includes('{{') && !/^https?:\/\//i.test(v.url)) this.err(`${at}.url`, 'only http and https addresses');
    // A path is a file of the widget or its project, never an address (the page fetches a path with the person's
    // sign-in, so an address there would carry it off the site): a scheme, "//" or "://" anywhere is refused, also
    // around {{ }}; the renderers refuse one that data brings in. The check is the renderer's own on the trimmed
    // value (a scheme of any length, two slashes of either kind at the start), so the lint passes nothing the
    // renderer then refuses (F235).
    if (d.key === 'path' && typeof v.path === 'string' && (/^[a-z][a-z0-9+.-]*:|^[\\/]{2}/i.test(v.path.trim()) || v.path.includes('://'))) this.err(`${at}.path`, 'a path, not an address: a web address goes in { "url": … }');
    else if (d.key === 'path' && typeof v.path === 'string' && !v.path.includes('{{')) { const pe = checkWritePath(v.path); if (pe) this.err(`${at}.path`, pe); }
    if (d.key === 'table') this.refs.push({ want: 'table', id: v.table, at: `${at}.table` });
    if (d.key === 'chart') this.refs.push({ want: 'chart', id: v.chart, at: `${at}.chart` });
    return out;
  }
  action(v, at, ctx, { only } = {}) {
    const list = Array.isArray(v) ? v : [v];
    if (Array.isArray(v) && (!v.length || v.length > 10)) { this.err(at, 'an action list has 1 to 10 actions'); return []; }
    return list.map((a, i) => {
      const aat = Array.isArray(v) ? `${at}[${i}]` : at;
      if (!isObj(a) || typeof a.kind !== 'string') { this.err(aat, `an action is { "kind": … } (${listWords(Object.keys(S.actions))})`); return a; }
      const spec = S.actions[a.kind];
      if (!spec) { this.err(`${aat}.kind`, `"${a.kind}" is not an action (${listWords(Object.keys(S.actions))})`); return a; }
      if (only && !only.includes(a.kind)) { this.err(`${aat}.kind`, `only ${listWords(only)} can run here`); return a; }
      const out = this.object(a, { type: 'object', fields: { kind: { type: 'string' }, ...spec.fields } }, aat, ctx);
      if (a.kind === 'run' && typeof a.name === 'string' && !this.actionNames.has(a.name)) this.err(`${aat}.name`, `"${a.name}" is not an action of widget.json (${this.actionNames.size ? listWords([...this.actionNames]) : 'it has none'})`);
      if (a.kind === 'prompt' && !(Array.isArray(this.m.allow) && this.m.allow.includes('prompt'))) this.err(aat, 'a prompt needs "allow": ["prompt"] in widget.json');
      if (a.kind === 'link' && typeof a.url === 'string' && !a.url.includes('{{') && !/^https?:\/\//i.test(a.url)) this.err(`${aat}.url`, 'only http and https addresses');
      if ((a.kind === 'sort' || a.kind === 'filter') && typeof a.table === 'string') this.refs.push({ want: 'table', id: a.table, at: `${aat}.table` });
      if (a.kind === 'save' && a.form !== undefined) this.refs.push({ want: 'form', id: a.form, at: `${aat}.form` });
      if (a.kind === 'save' && a.form === undefined && a.keys === undefined && !ctx.form) this.err(aat, 'save names "keys" or "form" (or sits in a form)');
      if (a.kind === 'sound') {
        if (has(a, 'sound') === has(a, 'src')) this.err(aat, `a sound plays one of the built-in sounds ("sound": ${listWords(S.sounds)}) or a file ("src"), not both`);
      }
      if (a.kind === 'speak' && typeof a.text === 'string' && !a.text.includes('{{') && a.text.length > S.limits.speakLength) this.err(`${aat}.text`, `speech is at most ${S.limits.speakLength} characters`);
      return out;
    });
  }
  object(v, spec, at, ctx) {
    if (!isObj(v)) { this.err(at, `${show(v)} must be an object`); return v; }
    const out = {};
    for (const [k, x] of Object.entries(v)) {
      const f = spec.fields[k];
      if (!f) { this.err(`${at}.${k}`, `not a part of this (${listWords(Object.keys(spec.fields).filter(n => n !== 'kind'))})`); continue; }
      out[k] = this.value(x, f, `${at}.${k}`, ctx);
    }
    for (const [k, f] of Object.entries(spec.fields)) if (f.required && !has(v, k)) this.err(`${at}.${k}`, 'is required');
    return out;
  }
  /** Checks one value against a field's spec; returns it normalised (slots and actions as lists). */
  value(v, spec, at, ctx, { noResp = false } = {}) {
    if (spec.responsive && !noResp && isObj(v) && !isResponsive(v) && Object.keys(v).length && !['object', 'components', 'component'].includes(spec.type) && !(spec.oneOf || []).some(a => a.type === 'object')) {
      this.err(at, `${show(v)}: by width is { narrow, medium, wide } (not ${Object.keys(v).filter(k => !CLASSES.includes(k)).join(', ')})`);
      return v;
    }
    if (spec.responsive && !noResp && isResponsive(v)) {
      const out = {};
      for (const k of Object.keys(v)) out[k] = this.value(v[k], spec, `${at}.${k}`, ctx, { noResp: true });
      return out;
    }
    if (spec.oneOf) {
      for (const alt of spec.oneOf) {
        const saveE = this.errors.length, saveW = this.warnings.length;
        const r = this.value(v, { ...alt, responsive: false }, at, ctx, { noResp: true });
        if (this.errors.length === saveE) return r;
        this.errors.length = saveE; this.warnings.length = saveW;
      }
      // Report the alternative of the value's own JSON kind, when there is one, for its exact words.
      const kind = Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v;
      const near = spec.oneOf.find(a => (kind === 'array' && (a.type === 'array' || a.type === 'components'))
        || (kind === 'object' && ['object', 'components', 'component'].includes(a.type))
        || (kind === 'number' && a.type === 'number'));
      if (near) return this.value(v, { ...near, responsive: spec.responsive }, at, ctx, { noResp: true });
      this.err(at, `${show(v)} is not allowed (${withResp(spec, describeSpec(spec))})`);
      return v;
    }
    switch (spec.type) {
      case 'any': return v;
      case 'text':
        if (typeof v === 'string') { this.template(v, at, ctx); return v; }
        if (typeof v === 'number' || typeof v === 'boolean') return v;
        if (isObj(v) && has(v, 'bind')) { this.bindObject(v, at, ctx); return v; }
        this.err(at, `${show(v)} is not text (a string, which may hold {{path}}, or { bind, format, empty })`); return v;
      case 'value':
        if (v === null || typeof v === 'number' || typeof v === 'boolean') return v;
        if (typeof v === 'string') { if (v.includes('{{')) this.template(v, at, ctx); else if (!isDateLiteral(v)) this.path(v, at, ctx); return v; }
        if (isObj(v) && has(v, 'bind')) { this.bindObject(v, at, ctx); return v; }
        this.err(at, `${show(v)} is not a value (a number, a path, a {{template}} or { bind })`); return v;
      case 'src':
        if (typeof v === 'string') {
          if (v.includes('{{')) { this.template(v, at, ctx); return v; }
          if (/^https:\/\//i.test(v)) { if (!spec.web) this.err(at, 'it comes from the widget\'s folder, its files or its project, never a web address'); return v; }
          if (/^[a-z]+:/i.test(v) && !/^[A-Za-z]:[\\/]/.test(v)) { this.err(at, spec.web ? 'only https addresses' : 'it comes from the widget\'s folder, its files or its project, never a web address'); return v; }
          if (v.includes('/')) { const pe = checkWritePath(v); if (pe) this.err(at, pe); return v; }
          this.path(v, at, ctx); return v;
        }
        if (isObj(v) && has(v, 'bind')) { this.bindObject(v, at, ctx); return v; }
        this.err(at, `${show(v)} is not a file (./x, files/x, a project path with its folder${spec.web ? ', an https address' : ''}, or a path to a value naming one)`); return v;
      case 'literal':
        if (typeof v === 'string') { if (v.includes('{{')) this.template(v, at, ctx); return v; }
        if (Array.isArray(v)) return v.map((x, i) => this.value(x, spec, `${at}[${i}]`, ctx));
        if (isObj(v)) { const o = {}; for (const [k, x] of Object.entries(v)) o[k] = this.value(x, spec, `${at}.${k}`, ctx); return o; }
        return v;
      case 'path':
        if (typeof v !== 'string') { this.err(at, `${show(v)} must be a path`); return v; }
        this.path(v, at, ctx); return v;
      case 'field':
        if (typeof v !== 'string' || !v || v.length > 80 || /[{}]/.test(v)) this.err(at, `${show(v)} is not a field name (a key of the rows, e.g. "status")`);
        return v;
      case 'bind':
        if (typeof v !== 'string' || !BIND_RE.test(v)) this.err(at, `${show(v)} is not a key to keep it in (store.<key> or state.<key>)`);
        return v;
      case 'id':
        if (typeof v !== 'string' || !ID_RE.test(v)) this.err(at, `${show(v)} is not a name (a letter, then letters, digits, _ or -, at most 40)`);
        return v;
      case 'string':
        if (typeof v !== 'string') { this.err(at, `${show(v)} must be a string`); return v; }
        if (spec.max && v.length > spec.max) this.err(at, `is over ${spec.max} characters`);
        if (spec.pattern && !new RegExp(spec.pattern).test(v)) this.err(at, `${show(v)} is not in the right form`);
        return v;
      case 'number': {
        if (typeof v !== 'number' || !Number.isFinite(v)) { this.err(at, `${show(v)} must be a number (${withResp(spec, describeSpec(spec))})`); return v; }
        const allowed = spec.values === 'gaps' ? S.gaps : spec.values;
        if (Array.isArray(allowed)) { if (!allowed.includes(v)) this.err(at, `${v} is not on the scale (${withResp(spec, listWords(allowed))})`); return v; }
        if (spec.integer && !Number.isInteger(v)) this.err(at, `${v} must be a whole number (${withResp(spec, describeSpec(spec))})`);
        else if (spec.max !== undefined && v > spec.max) this.err(at, `${v} is more than ${spec.max} (${withResp(spec, describeSpec(spec))})`);
        else if (spec.min !== undefined && v < spec.min) this.err(at, `${v} is less than ${spec.min} (${withResp(spec, describeSpec(spec))})`);
        return v;
      }
      case 'boolean':
        if (typeof v !== 'boolean') this.err(at, `${show(v)} must be true or false${spec.responsive ? ', or { narrow, medium, wide }' : ''}`);
        return v;
      case 'enum':
        if (!spec.values.includes(v)) this.err(at, `${show(v)} is not one of ${withResp(spec, listWords(spec.values))}`);
        return v;
      case 'format':
        if (!S.formats.includes(v)) this.err(at, `${show(v)} is not a format (${listWords(S.formats)})`);
        return v;
      case 'icon': this.icon(v, at); return v;
      case 'color':
        if (typeof v !== 'string' || !(/^#[0-9a-fA-F]{6}$/.test(v) || S.svg.colors.slice(0, -2).includes(v))) this.err(at, `${show(v)} is not a colour (#rrggbb or a token name: ${listWords(S.svg.colors.slice(0, -2))})`);
        return v;
      case 'regex': this.regex(v, at); return v;
      case 'svg': this.svg(v, at); return v;
      case 'cond': this.cond(v, at, ctx); return v;
      case 'tone': this.tone(v, spec, at, ctx); return v;
      case 'action': return this.action(v, at, ctx);
      case 'downloadFrom': return this.downloadFrom(v, at, ctx);
      case 'object': return this.object(v, spec, at, ctx);
      case 'array': {
        if (!Array.isArray(v)) { this.err(at, `${show(v)} must be a list`); return v; }
        if (spec.max !== undefined && v.length > spec.max) this.err(at, `has ${v.length} items; at most ${spec.max}`);
        if (spec.min !== undefined && v.length < spec.min) this.err(at, `needs at least ${spec.min} item${spec.min === 1 ? '' : 's'}`);
        return v.map((x, i) => this.value(x, spec.of, `${at}[${i}]`, ctx));
      }
      case 'map': {
        if (!isObj(v)) { this.err(at, `${show(v)} must be an object`); return v; }
        if (Object.keys(v).length > 40) this.err(at, 'has more than 40 keys');
        const out = {};
        for (const [k, x] of Object.entries(v)) out[k] = this.value(x, spec.of, `${at}.${k}`, ctx);
        return out;
      }
      case 'component': {
        const r = this.component(v, at, ctx);
        return r;
      }
      case 'components': {
        const list = Array.isArray(v) ? v : [v];
        if (Array.isArray(v) && v.length > S.limits.components) { this.err(at, `has ${v.length} components`); return []; }
        return list.map((c, i) => {
          const cat = Array.isArray(v) ? `${at}[${i}]` : at;
          if (spec.only && isObj(c) && !spec.only.includes(c.type)) { this.err(`${cat}.type`, `only ${listWords(spec.only)} here`); return c; }
          return this.component(c, cat, ctx);
        });
      }
      default:
        this.err(at, `the schema has no type ${show(spec.type)}`); return v;
    }
  }
  component(c, at, ctx) {
    const depth = (ctx.depth || 0) + 1;
    if (depth > S.limits.depth) { this.err(at, `deeper than ${S.limits.depth} levels`); return c; }
    if (++this.count > S.limits.components) { if (!this.tooMany) this.err(at, `more than ${S.limits.components} components`); this.tooMany = true; return c; }
    if (!isObj(c)) { this.err(at, `${show(c)} is not a component (an object with a "type")`); return c; }
    if (typeof c.type !== 'string') { this.err(`${at}.type`, 'a component needs a "type"'); return c; }
    const def = S.components[c.type];
    if (!def) { this.err(`${at}.type`, `"${c.type}" is not a native component. Native components: ${COMPONENT_NAMES.join(', ')}. Set "complex": true to build this widget in HTML instead.`); return c; }
    if (ctx.chip) {
      if (!S.chipTypes.includes(c.type)) { this.err(`${at}.type`, `a chip face holds only ${listWords(S.chipTypes)}`); return c; }
      const kinds = S.chipKinds[c.type];
      if (kinds && !kinds.includes(c.kind)) this.err(`${at}.kind`, `a chip face's ${c.type} is ${listWords(kinds)} only`);
    }
    if (c.type === 'audio' && has(c, 'autoplay')) { this.err(`${at}.autoplay`, 'a sound never starts by itself: the person presses play (use a "sound" action on a change instead)'); }
    // Rows: inside these, row.* and index are known in the per-row fields.
    const rowTypes = ['list', 'table', 'grid', 'timeline', 'checklist', 'graph', 'heatmap', 'calendar', 'progress', 'kv'];
    const inner = { ...ctx, depth, row: ctx.row || rowTypes.includes(c.type), form: c.type === 'form' ? c.id : ctx.form };
    const out = { type: c.type };
    for (const [k, v] of Object.entries(c)) {
      if (k === 'type') continue;
      if (c.type === 'audio' && k === 'autoplay') continue;
      const f = def.fields[k] || S.common[k];
      if (!f) { this.err(`${at}.${k}`, `not a field of ${c.type} (${listWords([...Object.keys(def.fields), ...Object.keys(S.common).filter(n => !def.fields[n])])})`); continue; }
      out[k] = this.value(v, f, `${at}.${k}`, inner);
    }
    for (const [k, f] of Object.entries(def.fields)) {
      if (!f.required || has(c, k)) continue;
      this.err(`${at}.${k}`, `${c.type} needs "${k}"`);
    }
    this.checkComponent(c, out, at, ctx);
    return out;
  }
  checkComponent(c, out, at, ctx) {
    const t = c.type, def = S.components[t];
    if (c.id !== undefined && typeof c.id === 'string') {
      if (this.ids.has(c.id)) this.err(`${at}.id`, `"${c.id}" is used twice (also at ${this.ids.get(c.id).at})`);
      else this.ids.set(c.id, { at, type: t });
    }
    if (def.kind === 'input' && !['button', 'download'].includes(t)) {
      if (c.bind === undefined && c.id === undefined) this.err(at, `${/^[aeiou]/.test(t) ? 'an' : 'a'} ${t} needs "bind" (store.<key> or state.<key>) or "id" (kept as store.<id>)`);
    }
    if (t === 'button' || t === 'form') {
      const v = t === 'button' ? c.variant : 'primary';
      if (v === 'primary') this.primaries.push(at);
    }
    if (t === 'button' && c.check !== undefined) for (const id of [].concat(c.check)) this.refs.push({ want: 'input', id, at: `${at}.check` });
    if (t === 'card' && c.children !== undefined && c.body !== undefined) this.err(`${at}.children`, 'a card takes "body" or "children", not both');
    if (t === 'card' && c.children !== undefined) { out.body = out.children; delete out.children; }
    if (t === 'card' && c.clickable === true && c.action === undefined) this.err(`${at}.action`, 'a clickable card needs "action"');
    if (t === 'grid' && (c.items !== undefined) !== (c.item !== undefined)) this.err(at, 'a grid from data needs both "items" and "item"');
    if (t === 'grid' && c.items !== undefined && c.children !== undefined) this.err(at, 'a grid takes "children" or "items" with "item", not both');
    if (t === 'kv' && (c.items === undefined) === (c.pairs === undefined)) this.err(at, 'kv takes "items" (a path) or "pairs", one of them');
    if (t === 'list' && c.item === undefined && c.title === undefined) this.err(at, 'a list needs "title" (row.*) or a row template "item"');
    if (t === 'choice' && (c.options === undefined) === (c.from === undefined)) this.err(at, 'a choice takes "options" or "from", one of them');
    if (t === 'chart') {
      const k = c.kind;
      if (k === 'pie') { if (c.slices === undefined && !(c.items !== undefined && c.x !== undefined && Array.isArray(c.series) && c.series.length === 1)) this.err(at, 'a pie needs "slices", or "items" with "x" (the label) and one series\' "y"'); }
      else if (!Array.isArray(c.series) || !c.series.length) this.err(`${at}.series`, `a ${k || 'chart'} chart needs "series"`);
      else c.series.forEach((s, i) => {
        if (!isObj(s)) return;
        if ((s.y === undefined) === (s.values === undefined)) this.err(`${at}.series[${i}]`, 'a series takes "y" (a field of the rows) or "values" (a path to numbers), one of them');
        if (s.y !== undefined && c.items === undefined) this.err(`${at}.series[${i}].y`, '"y" reads the chart\'s "items": give "items"');
      });
      if (k !== 'pie' && c.slices !== undefined) this.err(`${at}.slices`, 'only a pie has slices');
      if (['pie', 'spark'].includes(k) && (c.horizontal || c.stacked)) this.err(at, `a ${k} is neither horizontal nor stacked`);
      if (c.horizontal && k !== 'bar') this.err(`${at}.horizontal`, 'only bars are horizontal');
      if (c.stacked && !['bar', 'area'].includes(k)) this.err(`${at}.stacked`, 'only bars and areas stack');
      if (c.yMin !== undefined && c.yMax !== undefined && c.yMin >= c.yMax) this.err(`${at}.yMin`, 'yMin must be less than yMax');
    }
    if (t === 'graph' && Array.isArray(c.nodes) && Array.isArray(c.edges)) {
      const ids = new Set(c.nodes.filter(isObj).map(n => n.id));
      if (ids.size !== c.nodes.length) this.err(`${at}.nodes`, 'every node needs its own "id"');
      c.edges.forEach((e, i) => { if (isObj(e)) for (const k of ['from', 'to']) if (!ids.has(e[k])) this.err(`${at}.edges[${i}].${k}`, `"${e[k]}" is not a node`); });
    }
    if ((t === 'slider' || t === 'stepper' || t === 'input') && typeof c.min === 'number' && typeof c.max === 'number' && c.min >= c.max) this.err(`${at}.min`, 'min must be less than max');
    if (t === 'input' && typeof c.minLength === 'number' && typeof c.maxLength === 'number' && c.minLength > c.maxLength) this.err(`${at}.minLength`, 'minLength is more than maxLength');
    if (t === 'tabs' && c.selected !== undefined && typeof c.selected === 'string' && !c.selected.startsWith('state.')) this.err(`${at}.selected`, 'the shown tab is kept in local state (state.<key>)');
    if (t === 'checklist' && Array.isArray(c.items) && (c.text !== undefined || c.done !== undefined)) this.err(at, 'written-out rows carry their own text and done; "text" and "done" are for rows from data');
    if (t === 'checklist' && typeof c.items === 'string' && c.text === undefined) this.err(`${at}.text`, 'rows from data need "text" (row.*)');
    if (t === 'progress') {
      const k = c.kind || 'bar';
      if (k === 'steps' && c.items === undefined) this.err(`${at}.items`, 'steps need "items"');
      if (k === 'steps' && typeof c.items === 'string' && (c.text === undefined || c.status === undefined)) this.err(at, 'steps from data need "text" and "status" (row.*)');
      if (k !== 'steps' && c.value === undefined) this.err(`${at}.value`, `a ${k} needs "value"`);
      if (k !== 'segmented' && c.segments !== undefined) this.err(`${at}.segments`, 'only a segmented progress has segments');
      if (k !== 'gauge' && c.target !== undefined) this.err(`${at}.target`, 'only a gauge has a target');
    }
    if ((t === 'alert' || t === 'empty') && c.action !== undefined && c.actionLabel === undefined) this.err(`${at}.actionLabel`, `an ${t} with an action needs "actionLabel" (its button's words)`);
    if (t === 'section' && c.collapsed !== undefined && typeof c.collapsed === 'string' && !c.collapsed.startsWith('state.')) this.err(`${at}.collapsed`, 'whether it is collapsed is kept in local state (state.<key>)');
  }
  run() {
    const m = this.m;
    const known = S.manifest;
    for (const k of Object.keys(m)) if (!known[k]) this.warn(k, `"${k}" is not a field of widget.json (${listWords(Object.keys(known))})`);
    if (has(m, 'complex') && typeof m.complex !== 'boolean') this.err('complex', '"complex" is true or false');
    if (has(m, 'density') && !known.density.values.includes(m.density)) this.err('density', `${show(m.density)} is not a density (regular, compact)`);
    if (has(m, 'slot')) this.value(m.slot, known.slot, 'slot', {});
    if (has(m, 'icon')) this.icon(m.icon, 'icon');
    for (const k of ['store', 'state']) if (has(m, k) && !isObj(m[k])) this.err(k, `"${k}" is an object of keys and their starting values`);
    if (isObj(m.actions)) for (const [name, a] of Object.entries(m.actions)) {
      if (!isObj(a)) { this.err(`actions.${name}`, 'an action is an object with "kind"'); continue; }
      if (!S.manifestActions[a.kind]) { this.err(`actions.${name}.kind`, `${show(a.kind)} is not an action kind (${listWords(Object.keys(S.manifestActions))})`); continue; }
      const r = lintWriteAction(a);
      if (!r.ok) this.err(`actions.${name}`, r.error);
    }
    const ctx = { depth: 0 };
    let view = null, chipView = null, when = null;
    if (!has(m, 'view') || m.view === null) this.err('view', 'a native widget needs "view": one component, usually a stack');
    else view = this.component(m.view, 'view', ctx);
    if (isObj(m.chip) && has(m.chip, 'view')) {
      if (!Array.isArray(m.chip.view) || !m.chip.view.length || m.chip.view.length > 8) this.err('chip.view', 'a chip face is a list of 1 to 8 parts on one line');
      else chipView = m.chip.view.map((c, i) => this.component(c, `chip.view[${i}]`, { ...ctx, chip: true }));
    }
    if (has(m, 'when')) {
      if (!Array.isArray(m.when) || m.when.length > 20) this.err('when', '"when" is a list of at most 20 { "if": condition, "do": actions }');
      else m.when.forEach((w, i) => {
        if (!isObj(w)) { this.err(`when[${i}]`, 'is { "if": condition, "do": actions }'); return; }
        for (const k of Object.keys(w)) if (!['if', 'do'].includes(k)) this.err(`when[${i}].${k}`, 'not a part of a trigger (if, do)');
        if (!has(w, 'if')) this.err(`when[${i}].if`, 'is required'); else this.cond(w.if, `when[${i}].if`, ctx);
        if (!has(w, 'do')) this.err(`when[${i}].do`, 'is required'); else this.action(w.do, `when[${i}].do`, ctx, { only: S.triggerActions });
      });
      if (Array.isArray(m.when)) when = m.when.filter(isObj).map(w => ({ if: w.if, do: Array.isArray(w.do) ? w.do : [w.do] }));
    }
    for (const r of this.refs) {
      const hit = typeof r.id === 'string' ? this.ids.get(r.id) : null;
      const ok = hit && (r.want === 'input' ? S.components[hit.type].kind === 'input' && !['button', 'download'].includes(hit.type) : hit.type === r.want);
      if (!ok) this.err(r.at, `"${r.id}" is not the id of ${r.want === 'input' ? 'an input' : `a ${r.want}`} in this widget`);
    }
    if (this.primaries.length > 1) this.warn(this.primaries[1], `one primary button per widget (also at ${this.primaries[0]})`);
    return { view, chipView, when };
  }
}

/**
 * Checks a native widget's manifest against the schema (4.9). opts: icons (the set's names; without them
 * an icon is only checked for its form), hasHtml (the widget also has index.html: a warning).
 * A complex widget passes untouched ({ native: false }). ok is false when there is any error; the view is
 * then null, and the first error is what a client shows.
 * when is the manifest's triggers ({ if, do: [actions] }), which the doc carries beside the view.
 * @returns {{ ok: boolean, native: boolean, errors: { at: string, message: string }[], warnings: { at: string, message: string }[], view: object|null, chipView: object[]|null, when: object[]|null }}
 */
export function lintNative(manifest, opts = {}) {
  if (!isObj(manifest)) return { ok: false, native: false, errors: [{ at: '', message: 'widget.json must be a JSON object' }], warnings: [], view: null, chipView: null };
  if (has(manifest, 'complex') && typeof manifest.complex !== 'boolean') return { ok: false, native: false, errors: [{ at: 'complex', message: '"complex" is true or false' }], warnings: [], view: null, chipView: null };
  if (!isNative(manifest)) {
    const warnings = manifest.complex === true && has(manifest, 'view') ? [{ at: 'view', message: '"view" is not used: this widget is complex (its index.html draws it)' }] : [];
    return { ok: true, native: false, errors: [], warnings, view: null, chipView: null };
  }
  const L = new Linter(manifest, opts);
  const r = L.run() || {};
  if (opts.hasHtml) L.warn('index.html', 'index.html is not used: this widget is native. Set "complex": true to use it.');
  const ok = !L.errors.length;
  return { ok, native: true, errors: L.errors, warnings: L.warnings, view: ok ? r.view : null, chipView: ok ? (r.chipView || null) : null, when: ok ? (r.when || []) : null };
}

/** One line for a lint problem, as the agent reads it: "view.children[2].columns: 7 is more than 6 (…)". */
export function problemText(p) {
  return p.at ? `${p.at}: ${p.message}` : p.message;
}
