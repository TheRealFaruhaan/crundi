// Native widgets on the web: plain DOM from Crundi's own components (docs/build/redesign-6.md 4.11;
// the look of each in docs/design-system.md, "Native widgets: the components"; its CSS is
// src/design-system/widget-native.css, wv-). Loaded by the workbench and the compact chat page; the host
// (crundi-widgets.js) mounts a native widget's view here in place of a frame.
//
//   CrundiNative.mount(host, {
//     view, chipView, chip,                 the doc's (chip: draw chipView, the chip's face, on one line)
//     when,                                 the doc's sound and speech triggers
//     data: { src: value }, errors: { src: message }, revs: { src: revision }, store, storeDefaults, state,
//     context: { frame: 'dock'|'inline'|'cell'|'tab'|'chip'|'pop', platform: 'desktop'|'mobile', touch, muted },
//     call(op, args) -> Promise,            POST /api/widgets/call: store.set, prompt, emit, action
//     upload(file, meta) -> Promise,        POST /api/widgets/upload; meta { name, mime, signal, onProgress(0..1) }
//     fileUrl(ref, { download }) -> string, GET /api/widgets/file
//     openLink(url), toast(text), download(blob | url, name) -> Promise, speak(text) -> Promise (Crundi's voice),
//     fetch(url, init) -> Promise           the page's fetch with its session (a download's size: HEAD)
//     now, utc                              a fixed time and UTC (the style page and the tests); else the clock, local
//   }) -> { el, data(name, value, error, rev?), store(obj), context(ctx), check(id), preview(id, state), faults(), destroy() }
//   CrundiNative.layoutGraph(nodes, edges, dir)   the graph's layout (D6), the same as Android's
//   CrundiNative.format(value, fmt, now)          the formats (4.3)
//   CrundiNative.version
//
// Rules this file keeps (held by scripts/test-native-widgets.mjs and in review):
// - Nothing a widget or its data says becomes markup: text goes in through textContent, attributes through
//   setAttribute on elements this file made. Icons are the one set's own markup (CrundiDS.ic), chosen by name.
//   The limited SVG is parsed as XML, walked against the allowed list and shown as an <img> from a data: URL.
//   No eval, no Function, no frame.
// - The DOM is built once. Every bound value is a watcher that remembers what it drew and the sources, store
//   keys and state keys it read; new data re-runs only the watchers that read it, and a node is touched only
//   when its value changed. Lists patch their rows by key.
// - Nothing is drawn while idle: no appear animation, no value animation; tooltips only while a pointer is over a
//   chart or a finger is down; the countdown ticks once a second only while it runs and is on screen; a
//   recording's timer and level only while recording; an audio bar only while it plays.
// - The layout reflows by the width of each component's own container (CSS container queries in
//   widget-native.css), never by measuring. Only a chart, a graph and the drawing pad read their own width,
//   to draw at it.
(function () {
  'use strict';
  if (window.CrundiNative) return;

  // ─── Shared with src/widget-native.js ──────────────────────────────────
  // Everything between this line and "End of the shared part" is the server's reference implementation, copied
  // function for function (scripts/test-native-widgets.mjs compares each with src/widget-native.js). Change
  // it there and copy it here, never only here.

  const S = { widthClasses: { narrow: 0, medium: 480, wide: 900 } };
  const CLASSES = ['narrow', 'medium', 'wide'];
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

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
  function toText(v, empty = '–') {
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
  function toTime(v, { utc = false } = {}) {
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
  function format(value, fmt, { now = Date.now(), utc = false, empty = '–' } = {}) {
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
  function parsePath(p) {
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
  function readPath(p, ctx = {}) {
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
  function renderTemplate(str, ctx = {}, opts = {}) {
    const o = { now: ctx.now, utc: ctx.utc, ...opts };
    return String(str).replace(TEMPLATE_RE, (_, p, f) => format(readPath(p, ctx), f || '', o));
  }
  const DATE_LITERAL = /^\d{4}-\d{2}(?:-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})?)?)?$/;
  /** A string that is a date or a month ("2026-12", "2026-12-19", "2026-12-19T14:00:00Z") is itself, never a path. */
  function isDateLiteral(v) { return typeof v === 'string' && DATE_LITERAL.test(v); }
  /** A "value" field: a literal (a number, true or false, null, a date), a path, a template (text) or { bind }. */
  function evalValue(v, ctx = {}) {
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
  function evalLiteral(v, ctx = {}) {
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
  function evalPayloadText(v, ctx = {}) {
    if (v === undefined || v === null) return '';
    return typeof v === 'string' ? (v.includes('{{') ? renderTemplate(v, ctx, { empty: '' }) : v) : toText(v, '');
  }
  /** A "text" field as the words shown. */
  function evalText(v, ctx = {}) {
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
  function truthy(x) {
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
  function evalCond(c, ctx = {}) {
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
  function resolveTone(t, ctx = {}, fallback = 'default') {
    if (typeof t === 'string') return t;
    if (!isObj(t) || typeof t.path !== 'string') return fallback;
    const x = readPath(t.path, ctx);
    const key = x === undefined || x === null ? '' : (typeof x === 'object' ? JSON.stringify(x) : toText(x));
    if (isObj(t.map) && has(t.map, key)) return t.map[key];
    return typeof t.else === 'string' ? t.else : fallback;
  }

  // ─── Layout (4.2) ───

  /** The width class of a container this many CSS px (dp) wide. */
  function widthClass(w) {
    return w < S.widthClasses.medium ? 'narrow' : w < S.widthClasses.wide ? 'medium' : 'wide';
  }
  function isResponsive(v) {
    return isObj(v) && Object.keys(v).length > 0 && Object.keys(v).every(k => CLASSES.includes(k));
  }
  /** A responsive value for a class: its own, else the next wider one given, else the next narrower. */
  function resolveResponsive(v, cls) {
    if (!isResponsive(v)) return v;
    const i = CLASSES.indexOf(cls);
    for (let j = i; j < 3; j++) if (has(v, CLASSES[j])) return v[CLASSES[j]];
    for (let j = i - 1; j >= 0; j--) if (has(v, CLASSES[j])) return v[CLASSES[j]];
    return undefined;
  }
  /** How many columns a grid this wide has: its columns for the class, else auto-fit at least min wide. */
  function gridColumns(width, { columns, min = 140, gap = 8, count } = {}) {
    const cls = widthClass(width);
    const c = resolveResponsive(columns, cls);
    const g = resolveResponsive(gap, cls) ?? 8;
    if (typeof c === 'number') return c;
    let n = Math.max(1, Math.floor((width + g) / (min + g)));
    if (typeof count === 'number' && count > 0) n = Math.min(n, count);
    return n;
  }
  /** A split (or a row with stackBelow) this wide is a stack. */
  function splitStacked(width, stackBelow = 600) {
    return width < stackBelow;
  }
  /** A table this wide, showing this many columns, is drawn as a list. */
  function tableAsList(width, columnsShown, narrowAs = 'list') {
    return narrowAs === 'list' && widthClass(width) === 'narrow' && columnsShown > 3;
  }
  /** A chart's height in px: sm 96, md 140 (120 under 480), lg 220, or the figure; none given is sm under 360. */
  function chartHeight(width, height) {
    const h = resolveResponsive(height, widthClass(width));
    if (typeof h === 'number') return h;
    const k = h || (width < 360 ? 'sm' : 'md');
    return k === 'sm' ? 96 : k === 'lg' ? 220 : (width < 480 ? 120 : 140);
  }
  /** A metric's size: its own for the class, else sm in a narrow grid, else md. */
  function metricSize(size, { width, inGrid = false } = {}) {
    const s = resolveResponsive(size, widthClass(width));
    if (s) return s;
    return inGrid && widthClass(width) === 'narrow' ? 'sm' : 'md';
  }

  // ─── The graph's layout (D6) ───

  /** A node's size: 120 to 180 wide by its longer line (7 a character, rounded up to 4), 40 high, 52 with a second line. */
  function graphNodeSize(n) {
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
  function layoutGraph(nodes, edges, direction = 'lr') {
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

  // ─── End of the shared part ────────────────────────────────────────────

  // ─── Small pieces ──────────────────────────────────────────────────────

  const VERSION = 1;
  const SVGNS = 'http://www.w3.org/2000/svg';
  const DRAWN_ITEMS = 500;
  const toList = (v) => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]);
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const num = (v) => { const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN; return Number.isFinite(n) ? n : null; };
  const isSafeLink = (u) => typeof u === 'string' && /^https?:\/\/[^\s]+$/i.test(u.trim());

  /** An element this file makes: attributes set one by one, never markup. */
  function h(tag, cls, attrs) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (attrs) for (const k of Object.keys(attrs)) {
      const v = attrs[k];
      if (v === undefined || v === null || v === false) continue;
      e.setAttribute(k, v === true ? '' : String(v));
    }
    return e;
  }
  function sv(tag, attrs, cls) {
    const e = document.createElementNS(SVGNS, tag);
    if (cls) e.setAttribute('class', cls);
    if (attrs) for (const k of Object.keys(attrs)) { const v = attrs[k]; if (v !== undefined && v !== null && v !== false) e.setAttribute(k, String(v)); }
    return e;
  }
  function text(tag, cls, t) { const e = h(tag, cls); if (t !== undefined && t !== null && t !== '') e.textContent = String(t); return e; }
  /** Writes text only when it changed (a node untouched is a node not redrawn). */
  function setText(el, t) { const s = t === undefined || t === null ? '' : String(t); if (el.textContent !== s) el.textContent = s; }
  function setAttr(el, k, v) {
    if (v === undefined || v === null || v === false) { if (el.hasAttribute(k)) el.removeAttribute(k); return; }
    const s = v === true ? '' : String(v);
    if (el.getAttribute(k) !== s) el.setAttribute(k, s);
  }
  function setClass(el, c, on) { if (el.classList.contains(c) !== !!on) el.classList.toggle(c, !!on); }
  /** Shown or hidden ([hidden]). An svg has no hidden property, only the attribute (.wv-root [hidden] hides both). */
  function setHidden(el, hide) {
    if (typeof SVGElement !== 'undefined' && el instanceof SVGElement) { if (el.hasAttribute('hidden') !== !!hide) { if (hide) el.setAttribute('hidden', ''); else el.removeAttribute('hidden'); } return; }
    if (el.hidden !== !!hide) el.hidden = !!hide;
  }
  function empty(el) { while (el.firstChild) el.removeChild(el.firstChild); }

  // Icons: the one set's own markup (CrundiDS.ic over window.CRUNDI_ICONS), chosen by name, parsed once and cloned.
  const ICONS = new Map();
  function icon(name, cls) {
    let node = ICONS.get(name);
    if (node === undefined) {
      const D = window.CrundiDS;
      const mk = D && D.ic && typeof name === 'string' ? D.ic(name) : '';
      node = null;
      if (mk) { const t = document.createElement('template'); t.innerHTML = mk; node = t.content.firstChild; }
      ICONS.set(name, node);
    }
    const el = node ? node.cloneNode(true) : h('span', 'ic');
    if (cls) for (const c of String(cls).split(/\s+/)) if (c) el.classList.add(c);
    return el;
  }
  function spinner() { return h('span', 'ds-spin', { 'aria-hidden': 'true' }); }

  /** A small button of the design system. variant: '' | 'primary' | 'ghost' | 'danger'. */
  function button(label, { variant = '', sm = true, ic = '', cls = '' } = {}) {
    const b = h('button', 'ds-btn' + (sm ? ' ds-btn--sm' : '') + (variant ? ' ds-btn--' + variant : '') + (cls ? ' ' + cls : ''), { type: 'button' });
    if (ic) b.appendChild(icon(ic));
    if (label) b.appendChild(text('span', 'wv-btn__t', label));
    return b;
  }
  function iconButton(ic, label, { row = true, cls = '' } = {}) {
    const b = h('button', 'ds-ib' + (row ? ' ds-ib--row' : '') + (cls ? ' ' + cls : ''), { type: 'button', title: label, 'aria-label': label });
    b.appendChild(icon(ic));
    return b;
  }
  /** The alert line (ds-alert): bad, warn or info; an optional small button. */
  /** The arrows among a group's items, and its one Tab stop: the shell's own (CrundiDS). */
  function roving(group, items) { const D = window.CrundiDS; if (D && D.roving) D.roving(group, items); }
  function tabStop(group) { const D = window.CrundiDS; if (D && D.tabStop) D.tabStop(group); }
  function alertLine(tone, words, actLabel, onAct) {
    const a = h('div', 'ds-alert wv-alert wv-alert--' + (tone || 'bad'), { role: tone === 'info' ? 'status' : 'alert' });
    a.appendChild(icon(tone === 'info' ? 'info' : 'alert-triangle', 'ds-alert__ic'));
    a.appendChild(text('span', 'ds-alert__t', words));
    // Retry is the small default button with the refresh icon wherever something failed (design system, phase 6).
    if (actLabel) { const b = button(actLabel, { cls: 'ds-alert__act', ic: actLabel === 'Retry' ? 'refresh' : '' }); b.addEventListener('click', (e) => { e.stopPropagation(); onAct && onAct(); }); a.appendChild(b); }
    return a;
  }
  const TONES = ['ok', 'warn', 'bad', 'info', 'muted', 'meta'];
  const tone = (t) => (TONES.includes(t) ? t : 'default');
  const SERIES = ['series-1', 'series-2', 'series-3', 'series-4', 'series-5', 'series-6', 'series-7', 'series-8'];

  // ─── Watching what a view reads ────────────────────────────────────────
  // A watcher's compute runs with TRACK set: every source, store key and state key it reads (through the proxies
  // below, which the shared readPath reaches as ctx.data, ctx.store and ctx.state) is noted. New data re-runs only the
  // watchers whose notes name it, and a watcher's apply runs only when its value changed.

  let TRACK = null;
  const UNSET = {};
  function tracker(target, prefix) {
    const note = (k) => { if (TRACK && typeof k === 'string') TRACK.add(prefix + k); };
    return new Proxy(target, {
      get(t, k) { note(k); return t[k]; },
      has(t, k) { note(k); return k in t; },
      getOwnPropertyDescriptor(t, k) { note(k); return Object.getOwnPropertyDescriptor(t, k); },
      ownKeys(t) { if (TRACK) TRACK.add(prefix + '*'); return Reflect.ownKeys(t); },
      set() { return false; }, deleteProperty() { return false; },
    });
  }
  function keyOf(v) {
    if (v === undefined) return 'u';
    if (v === null || typeof v !== 'object') return typeof v + ':' + String(v);
    try { return 'o:' + JSON.stringify(v); } catch (e) { return 'x:' + Math.random(); }
  }
  function hit(deps, changed) {
    for (const d of deps) {
      if (changed.has(d)) return true;
      const p = d.slice(0, d.indexOf(':') + 1);
      if (changed.has(p + '*')) return true;
      if (d.endsWith(':*')) for (const c of changed) if (c.startsWith(p)) return true;
    }
    return false;
  }

  /** A scope: the watchers of one part of a view (the view, a list's row, a tab's body), disposed together. */
  class Scope {
    constructor(M, parent, ctx) {
      this.M = M; this.parent = parent; this.ctx = ctx; this.ws = []; this.kids = []; this.offs = []; this.dead = false;
      if (parent) parent.kids.push(this);
    }
    child(ctx) { return new Scope(this.M, this, ctx || this.ctx); }
    /** compute(ctx) -> value (tracked); apply(value, previous) when it changed. Returns the watcher. */
    bind(compute, apply) {
      const w = { compute, apply, deps: new Set(), last: UNSET, lastVal: undefined };
      this.ws.push(w);
      this.run(w);
      return w;
    }
    run(w, force) {
      if (this.dead) return;
      const prev = TRACK; const deps = new Set(); TRACK = deps;
      let v;
      try { v = w.compute(this.ctx); } catch (e) { v = undefined; this.M.fault(e); } finally { TRACK = prev; }
      w.deps = deps;
      const k = keyOf(v);
      if (!force && k === w.last) return;
      const before = w.lastVal;
      w.last = k; w.lastVal = v;
      try { w.apply(v, before); } catch (e) { this.M.fault(e); }
    }
    /** Re-runs every watcher here and below (a row whose data changed). Each still touches only what changed. */
    rerun() { if (this.dead) return; for (const w of this.ws.slice()) this.run(w); for (const k of this.kids.slice()) k.rerun(); }
    on(fn) { this.offs.push(fn); }
    listen(el, type, fn, opts) { el.addEventListener(type, fn, opts); this.offs.push(() => el.removeEventListener(type, fn, opts)); }
    dispose() {
      if (this.dead) return;
      this.dead = true;
      for (const k of this.kids.slice()) k.dispose();
      for (const f of this.offs) { try { f(); } catch (e) { /* gone */ } }
      this.offs = []; this.ws = []; this.kids = [];
      if (this.parent) { const i = this.parent.kids.indexOf(this); if (i >= 0) this.parent.kids.splice(i, 1); }
    }
  }
  function walk(scope, changed) {
    if (scope.dead) return;
    for (const w of scope.ws.slice()) if (!scope.dead && hit(w.deps, changed)) scope.run(w);
    for (const k of scope.kids.slice()) walk(k, changed);
  }

  function makeCtx(M, row, index) {
    return {
      get data() { return M.pData; }, get store() { return M.pStore; }, get storeDefaults() { return M.pDefs; }, get state() { return M.pState; },
      get now() { return M.now(); }, get utc() { return M.utc; }, row, index,
    };
  }
  /** Sets one key inside a value (a copy of each object on the way), for store.a.b and state.a.b. */
  function setIn(base, parts, value) {
    if (!parts.length) return value;
    const [k, ...rest] = parts;
    const copy = Array.isArray(base) ? base.slice() : isObj(base) ? Object.assign({}, base) : (typeof k === 'number' ? [] : {});
    copy[k] = setIn(copy[k], rest, value);
    return copy;
  }
  const words = (e, fallback) => {
    const m = e && (e.error || e.message) ? String(e.error || e.message) : String(fallback || 'it did not work');
    return /failed to fetch|networkerror|load failed|server cannot be reached/i.test(m) ? 'the server cannot be reached' : m.replace(/\.$/, '');
  };

  // ─── The mount ─────────────────────────────────────────────────────────

  const SURFACE = { dock: 'bg2', inline: 'bg2', pop: 'bg2', chip: 'bg2', cell: 'bg1', tab: 'bg0' };

  function mount(host, o) {
    o = o || {};
    const M = {
      o, data: {}, revs: {}, was: {}, store: {}, defs: {}, state: {}, utc: !!o.utc, fixedNow: typeof o.now === 'number' ? o.now : (typeof o.now === 'string' ? toTime(o.now) : null),
      drawnAt: Date.now(), tables: {}, charts: {}, forms: {}, inputs: {}, previews: {}, menus: [], faults: [], ctxInfo: {}, playing: null, dead: false,
    };
    M.now = () => (M.fixedNow !== null ? M.fixedNow : M.drawnAt);
    for (const [k, v] of Object.entries(o.data || {})) M.data[k] = { value: v, error: isObj(o.errors) && o.errors[k] ? String(o.errors[k]) : undefined };
    if (isObj(o.errors)) for (const [k, e] of Object.entries(o.errors)) if (!has(M.data, k) && e) M.data[k] = { value: undefined, error: String(e) };
    for (const [k, v] of Object.entries(isObj(o.revs) ? o.revs : {})) if (typeof v === 'number' && Number.isFinite(v)) M.revs[k] = v;
    M.was = Object.assign({}, M.revs);
    Object.assign(M.store, isObj(o.store) ? o.store : {});
    Object.assign(M.defs, isObj(o.storeDefaults) ? o.storeDefaults : {});
    Object.assign(M.state, isObj(o.state) ? JSON.parse(JSON.stringify(o.state)) : {});
    M.pData = tracker(M.data, 'src:'); M.pStore = tracker(M.store, 'store:'); M.pDefs = tracker(M.defs, 'store:'); M.pState = tracker(M.state, 'state:');
    M.fault = (e) => { if (M.faults.length < 20) M.faults.push(String(e && e.message || e)); if (typeof o.onFault === 'function') { try { o.onFault(e); } catch (x) { /* none */ } } };
    M.call = (op, args) => {
      if (typeof o.call !== 'function') return Promise.resolve({ ok: false, error: 'this page cannot do that' });
      return Promise.resolve().then(() => o.call(op, args)).then((r) => (r && typeof r === 'object' ? r : { ok: true }), (e) => ({ ok: false, error: words(e) }));
    };
    M.toast = (t) => { if (typeof o.toast === 'function') o.toast(t); };
    M.changed = (keys) => {
      if (M.dead) return;
      if (M.fixedNow === null) M.drawnAt = Date.now();
      walk(M.root, new Set(keys));
      M.was = Object.assign({}, M.revs);
    };
    M.muted = () => !!M.ctxInfo.muted;

    const chip = !!o.chip;
    const root = h('div', 'wv-root' + (chip ? ' wv-chipface' : ''));
    M.el = root;
    M.root = new Scope(M, null, makeCtx(M));
    const setContext = (c) => {
      M.ctxInfo = Object.assign({}, M.ctxInfo, c || {});
      const frame = M.ctxInfo.frame || (chip ? 'chip' : 'cell');
      for (const s of ['bg0', 'bg1', 'bg2']) setClass(root, 'wv-on-' + s, SURFACE[frame] === s || (!SURFACE[frame] && s === 'bg1'));
      setClass(root, 'wv-compact', (o.density || (o.view && o.view.density)) === 'compact');
      setClass(root, 'wv-touch', !!M.ctxInfo.touch);
      setAttr(root, 'data-frame', frame);
    };
    setContext(o.context);
    // Taps that land outside a chart hide its tooltip (touch); one listener while a tooltip shows, added by the chart.
    M.env = { M, form: null, inGrid: false, inRow: false, card: false };
    try {
      if (chip) drawChip(M, root, o.chipView || []);
      else if (o.view) { const el = build(o.view, M.root, M.env); if (el) root.appendChild(el); }
      else root.appendChild(failedState('This widget has nothing to draw'));
    } catch (e) { M.fault(e); empty(root); root.appendChild(failedState('This widget could not be drawn: ' + words(e))); }
    if (!chip) whenTriggers(M, o.when);
    host.appendChild(root);

    return {
      el: root,
      /** rev: the source's revision on the server (optional), which tells copies of one widget the same change apart. */
      data(name, value, error, rev) {
        if (M.dead || typeof name !== 'string') return;
        if (typeof rev === 'number' && Number.isFinite(rev)) { if (rev < M.revs[name]) startedAnew(M, name); M.revs[name] = rev; }
        const prev = has(M.data, name) ? M.data[name] : null;
        const err = error ? String(error) : undefined;
        if (prev && keyOf(prev.value) === keyOf(value) && prev.error === err) { M.was = Object.assign({}, M.revs); return; }
        M.data[name] = { value, error: err };
        M.changed(['src:' + name]);
      },
      store(obj) {
        if (M.dead) return;
        const next = isObj(obj) ? obj : {};
        const keys = [];
        for (const k of Object.keys(M.store)) if (!has(next, k)) { delete M.store[k]; keys.push('store:' + k); }
        for (const k of Object.keys(next)) if (!has(M.store, k) || keyOf(M.store[k]) !== keyOf(next[k])) { M.store[k] = next[k]; keys.push('store:' + k); }
        if (keys.length) M.changed(keys);
      },
      context(c) { if (!M.dead) setContext(c); },
      /** Checks a form (or one input) as its button would: the errors show, focus goes to the first. -> passed */
      check(id, opt) { const quiet = !!(opt && opt.quiet); const f = M.forms[id]; if (f) return f.check(quiet); const c = M.inputs[id]; return c ? !c.check() : true; },
      /** Shows one state of a component by its id, for the design system page and widget_render: saving, saved, failed, uploading,
       * upload-failed, busy, disabled, refused, insecure, missing. */
      preview(id, state) { const p = M.previews[id]; if (p) { try { p(state); } catch (e) { M.fault(e); } } },
      faults() { return M.faults.slice(); },
      destroy() {
        if (M.dead) return;
        M.root.dispose();
        M.dead = true;
        stopPlaying(M);
        // A popover or sheet of ours still open goes with its scrim and layer before its element does.
        const D = window.CrundiDS;
        if (D && D.closePop && M.menus.some((m) => (D.popOpen ? D.popOpen(m) : !m.hidden))) { try { D.closePop(); } catch (e) { /* gone */ } }
        for (const m of M.menus) { try { m.remove(); } catch (e) { /* gone */ } }
        if (root.parentNode) root.parentNode.removeChild(root);
      },
    };
  }

  function failedState(words) {
    const box = h('div', 'wv-failed');
    box.appendChild(alertLine('bad', words));
    return box;
  }

  // ─── Store and state: setting a key ────────────────────────────────────

  /** Sets a state key now, or saves a store key (the change shows at once; the server's answer comes after). */
  function setKey(M, path, value) {
    const parts = parsePath(path);
    if (!parts || parts.length < 2 || (parts[0] !== 'state' && parts[0] !== 'store')) return Promise.resolve({ ok: false, error: 'not a store or state key' });
    const top = parts[1];
    if (parts[0] === 'state') {
      const next = setIn(M.state[top], parts.slice(2), value);
      if (keyOf(next) !== keyOf(M.state[top])) { M.state[top] = next; M.changed(['state:' + top]); }
      return Promise.resolve({ ok: true });
    }
    const cur = has(M.store, top) ? M.store[top] : M.defs[top];
    const next = setIn(cur, parts.slice(2), value);
    return saveStore(M, top, next);
  }
  function saveStore(M, key, value) {
    const before = has(M.store, key) ? M.store[key] : UNSET;
    M.store[key] = value;
    if (keyOf(before) !== keyOf(value)) M.changed(['store:' + key]);
    return M.call('store.set', { key, value }).then((r) => {
      if (r && r.ok === false) return { ok: false, error: words(r) };
      return { ok: true };
    });
  }
  /** A src field: ./x, files/x, a project path, https, a template, or a path naming one (an upload's { ref }). */
  function resolveSrc(v, ctx) {
    if (typeof v !== 'string') return isObj(v) && typeof v.bind === 'string' ? srcOf(readPath(v.bind, ctx)) : '';
    if (v.includes('{{')) return renderTemplate(v, ctx);
    if (/^(\.\/|files\/|https:\/\/)/.test(v) || v.includes('/')) return v;
    return srcOf(readPath(v, ctx));
  }
  function srcOf(x) {
    if (typeof x === 'string') return x;
    if (Array.isArray(x)) return srcOf(x[0]);
    if (isObj(x) && typeof x.ref === 'string') return x.ref;
    return '';
  }
  /** A file's address on this page. A web address is never fetched as a file (the page's fetch carries its sign-in):
   *  only a sound or a player may name an https one, which the browser plays itself; a download never. */
  function fileUrl(M, ref, download) {
    if (!ref || typeof ref !== 'string') return '';
    if (/^[a-z][a-z0-9+.-]*:|^[\\/]{2}/i.test(ref.trim())) return !download && /^https:\/\//i.test(ref.trim()) ? ref.trim() : '';
    return typeof M.o.fileUrl === 'function' ? String(M.o.fileUrl(ref, { download: !!download }) || '') : '';
  }

  // ─── Actions (4.5): one or a list, run in order, stopping at the first that fails ───

  /** opt: { form (its controller), el (the pressed element), press (true when a person pressed it), done (what ran
   *  before these, e.g. a form's own save) }. -> { ok, error, line? }: line is the whole failure line when earlier steps
   *  did their part ("Saved and ran note, but could not tell the chat: …"), so it never reads as if nothing happened. */
  async function runActions(M, scope, actions, opt) {
    const done = (opt && opt.done ? opt.done.slice() : []);
    for (const a of toList(actions)) {
      if (!isObj(a)) continue;
      let r;
      try { r = await runAction(M, scope, a, opt || {}); } catch (e) { r = { ok: false, error: words(e) }; }
      if (!r || r.ok === false) {
        const error = r && r.error ? r.error : 'it did not work';
        return done.length ? { ok: false, error, line: stepsDone(done) + ', but could not ' + stepWords(a)[1] + ': ' + error } : { ok: false, error };
      }
      const did = stepWords(a)[0];
      // A step said once, wherever it repeats ("Saved and ran note", not "Saved, ran note and saved").
      if (did && !done.includes(did)) done.push(did);
    }
    return { ok: true };
  }
  /** An action's words: [what it did, what it could not do]. Only what keeps or sends something says what it did. */
  function stepWords(a) {
    const nm = typeof a.name === 'string' && a.name ? a.name : '';
    switch (a.kind) {
      case 'save': case 'set': case 'toggle': return ['saved', 'save'];
      case 'run': return [nm ? 'ran ' + nm : 'ran the action', nm ? 'run ' + nm : 'run the action'];
      case 'emit': return ['told Claude', 'tell Claude'];
      case 'prompt': return ['told the chat', 'tell the chat'];
      case 'download': return ['downloaded it', 'download it'];
      case 'copy': return ['', 'copy it'];
      case 'link': return ['', 'open the link'];
      default: return ['', 'do that'];
    }
  }
  /** "Saved", "Saved and ran note", "Saved, ran note and told Claude". */
  function stepsDone(done) {
    const s = done.length > 1 ? done.slice(0, -1).join(', ') + ' and ' + done[done.length - 1] : done[0];
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  async function runAction(M, scope, a, opt) {
    const ctx = scope.ctx;
    switch (a.kind) {
      case 'prompt': {
        // Text sent on: a missing value is empty here ("–" is for display only).
        const text = evalPayloadText(a.text, ctx);
        const files = [];
        for (const p of toList(a.attach)) for (const f of toList(readPath(p, ctx))) if (isObj(f) && f.ref) files.push(f.ref);
        return M.call('prompt', files.length ? { text, attach: files } : { text });
      }
      case 'link': {
        const url = evalText(a.url, ctx).trim();
        if (!isSafeLink(url)) return { ok: false, error: 'only http and https addresses open' };
        if (typeof M.o.openLink === 'function') M.o.openLink(url); else window.open(url, '_blank', 'noopener');
        return { ok: true };
      }
      case 'set': return setKey(M, a.key, evalLiteral(a.value, ctx));
      case 'toggle': return setKey(M, a.key, !truthy(readPath(a.key, ctx)));
      case 'save': {
        const form = a.form ? M.forms[a.form] : opt.form;
        if (form && !a.keys) return form.save();
        const out = [];
        for (const k of toList(a.keys)) {
          const ins = Object.values(M.inputs).filter((c) => c.path === k);
          if (ins.length) for (const c of ins) out.push(c.saveNow());
          else { const v = readPath(k, ctx); out.push(setKey(M, k, v)); }
        }
        const rs = await Promise.all(out);
        return rs.find((r) => r && r.ok === false) || { ok: true };
      }
      case 'copy': {
        const t = evalText(a.text, ctx);
        const ok = await copyText(t);
        if (ok) M.toast('Copied');
        return ok ? { ok: true } : { ok: false, error: 'this browser did not allow copying' };
      }
      case 'sort': { const t = M.tables[a.table]; if (t) t.sortBy(a.by, a.order || 'toggle'); return { ok: true }; }
      case 'filter': { const t = M.tables[a.table]; if (t) t.filterBy(evalText(a.value, ctx)); return { ok: true }; }
      case 'emit': return M.call('emit', { name: String(a.name || ''), payload: evalLiteral(a.payload === undefined ? {} : a.payload, ctx) });
      case 'run': return M.call('action', { name: String(a.name || ''), params: evalLiteral(a.params === undefined ? {} : a.params, ctx) });
      case 'download': return startDownload(M, scope, a.from, a.name);
      case 'sound': playSound(M, scope, a, !!opt.press); return { ok: true };
      case 'speak': speak(M, evalText(a.text, ctx).slice(0, 300), !!opt.press); return { ok: true };
      default: return { ok: false, error: 'this action is not known here: ' + String(a.kind) };
    }
  }
  function copyText(t) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(t).then(() => true, () => copyByHand(t));
    } catch (e) { /* below */ }
    return Promise.resolve(copyByHand(t));
  }
  function copyByHand(t) {
    const ta = h('textarea', 'wv-offscreen'); ta.value = t; document.body.appendChild(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    return ok;
  }

  // ─── Sound and speech (4.5) ────────────────────────────────────────────
  // The built-in sounds are notes, not files, so every client makes the same ones (Android: the same table through
  // AudioTrack): [hertz, start s, length s, wave]. One sound plays per widget at a time; a new one stops the last.

  const SOUNDS = {
    chime: [[880, 0, 0.35, 'sine'], [1320, 0.12, 0.5, 'sine']],
    success: [[660, 0, 0.16, 'sine'], [990, 0.14, 0.32, 'sine']],
    warning: [[440, 0, 0.18, 'triangle'], [440, 0.26, 0.18, 'triangle']],
    error: [[330, 0, 0.22, 'triangle'], [220, 0.2, 0.36, 'triangle']],
    tick: [[2000, 0, 0.03, 'square']],
  };
  let gestured = false;
  const noteGesture = () => { gestured = true; };
  try { window.addEventListener('pointerdown', noteGesture, { capture: true, passive: true }); window.addEventListener('keydown', noteGesture, { capture: true }); } catch (e) { /* none */ }
  const hadGesture = () => gestured || !!(navigator.userActivation && navigator.userActivation.hasBeenActive);
  let audioCtx = null;
  function stopPlaying(M) {
    const p = M.playing; M.playing = null;
    if (p && p.stop) { try { p.stop(); } catch (e) { /* gone */ } }
  }
  function playing(M, handle) { stopPlaying(M); M.playing = handle; }
  function skipped(M, why) { M.call('emit', { name: '$sound-skipped', payload: { reason: why } }); }
  function playSound(M, scope, a, press) {
    if (M.muted()) return;
    if (!press && !hadGesture()) { skipped(M, 'the page has not been pressed yet, so the browser does not allow sound'); return; }
    const max = clamp(num(a.maxSeconds) || 10, 0.1, 10);
    if (a.sound && SOUNDS[a.sound]) {
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        audioCtx = audioCtx || new AC();
        if (audioCtx.state === 'suspended') audioCtx.resume();
        const t0 = audioCtx.currentTime + 0.01, nodes = [];
        for (const [hz, at, len, wave] of SOUNDS[a.sound]) {
          const osc = audioCtx.createOscillator(), g = audioCtx.createGain();
          osc.type = wave; osc.frequency.value = hz;
          g.gain.setValueAtTime(0.0001, t0 + at);
          g.gain.exponentialRampToValueAtTime(0.25, t0 + at + 0.01);
          g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len);
          osc.connect(g); g.connect(audioCtx.destination);
          osc.start(t0 + at); osc.stop(t0 + at + len + 0.02);
          nodes.push(osc);
        }
        playing(M, { stop: () => nodes.forEach((n) => { try { n.stop(); } catch (e) { /* ended */ } }) });
      } catch (e) { skipped(M, words(e)); }
      return;
    }
    const src = fileUrl(M, resolveSrc(a.src, scope.ctx));
    if (!src) return;
    const el = new Audio(src);
    let timer = 0;
    const stop = () => { clearTimeout(timer); try { el.pause(); } catch (e) { /* gone */ } el.removeAttribute('src'); };
    el.addEventListener('ended', () => { clearTimeout(timer); if (M.playing && M.playing.el === el) M.playing = null; }, { once: true });
    playing(M, { el, stop });
    el.play().then(() => { timer = setTimeout(stop, max * 1000); }, (e) => { if (!press) skipped(M, words(e)); });
  }
  function speak(M, t, press) {
    if (!t || M.muted()) return;
    if (!press && !hadGesture()) { skipped(M, 'the page has not been pressed yet, so the browser does not allow speech'); return; }
    const device = () => {
      if (M.dead || !window.speechSynthesis || typeof SpeechSynthesisUtterance !== 'function') return;
      const u = new SpeechSynthesisUtterance(t);
      playing(M, { stop: () => window.speechSynthesis.cancel() });
      window.speechSynthesis.cancel(); window.speechSynthesis.speak(u);
    };
    if (typeof M.o.speak === 'function') {
      // Crundi's voice answers later: a reply that lands after the widget went is stopped, never played.
      Promise.resolve().then(() => M.o.speak(t)).then((r) => {
        if (M.dead) { if (r && typeof r.stop === 'function') { try { r.stop(); } catch (e) { /* gone */ } } return; }
        if (r && typeof r.stop === 'function') playing(M, r); else if (r === false) device();
      }, device);
      return;
    }
    device();
  }
  // "when" (4.5): sound or speech when a condition becomes true on new data, never on the first values, and once for all
  // copies of a widget on the page (its pane, its popover, one opened later): o.widget names it, "<project>/<id>". What
  // has played is kept for the widget, not for a copy, with the revisions the rule's sources had then
  // (scripts/fixtures/native-widgets/when.json): it plays again once a copy heard it turn false, or was itself still
  // false at a later revision; an older revision than it played at counts for nothing. The last copy takes it along.

  const HEARD = new Map(); // widget -> { n: its copies, rules: Map(rule -> { on, at, by, t }) }
  const SAME_TURN = 2000; // another copy's turn within this, with nothing newer in the data, is the same one
  const below = (a, b) => Object.keys(a).some((k) => a[k] < b[k]);
  /** A server that began again counts its revisions from the start. */
  function startedAnew(M, name) { if (M.heard) for (const r of M.heard.rules.values()) delete r.at[name]; }
  /** A copy heard the rule `key`, which reads `names`, turn true (or false): whether it plays now. */
  function playsNow(M, key, names, now) {
    const rules = M.heard.rules, t = Date.now();
    const r = rules.get(key) || { on: false, at: {}, by: null, t: 0 };
    if (below(M.revs, r.at)) return false;
    if (!now) { r.on = false; return false; }
    if (r.on ? !below(r.at, M.was) : r.by && r.by !== M && !below(r.at, M.revs) && t - r.t < SAME_TURN) return false;
    const at = {};
    for (const n of names) if (has(M.revs, n)) at[n] = M.revs[n];
    rules.set(key, { on: true, at, by: M, t });
    return true;
  }
  function whenTriggers(M, when) {
    const all = toList(when).filter(isObj);
    if (!all.length) return;
    const id = typeof M.o.widget === 'string' ? M.o.widget : '';
    const H = M.heard = (id && HEARD.get(id)) || { n: 0, rules: new Map() };
    H.n++;
    if (id) HEARD.set(id, H);
    M.root.on(() => {
      for (const r of H.rules.values()) if (r.by === M) r.on = false;
      if (!--H.n) HEARD.delete(id);
    });
    all.forEach((w, i) => {
      let first = true;
      const rule = M.root.bind((ctx) => evalCond(w.if, ctx), (now) => {
        if (first) { first = false; return; }
        const names = [...rule.deps].filter((d) => d.startsWith('src:')).map((d) => d.slice(4));
        if (!playsNow(M, i + '#' + keyOf(w.if), names.includes('*') ? Object.keys(M.revs) : names, !!now)) return;
        for (const a of toList(w.do)) if (isObj(a) && (a.kind === 'sound' || a.kind === 'speak')) runAction(M, M.root, a, { press: false });
      });
    });
  }

  // ─── Building a view ───────────────────────────────────────────────────

  const B = {};
  function build(c, scope, env) {
    if (!isObj(c)) return null;
    const fn = B[c.type];
    let el;
    if (!fn) el = failedState('"' + String(c.type) + '" is not a native component');
    else el = fn(c, scope, env);
    if (!el) return null;
    decorate(el, c, scope, env);
    return el;
  }
  function kids(list, scope, env, parent) {
    for (const k of toList(list)) { const el = build(k, scope, env); if (el) parent.appendChild(el); }
    return parent;
  }
  /** One option resolved for each width class, as three classes (prefix-n…, prefix-m…, prefix-w…). */
  function rc(prefix, v, conv) {
    if (v === undefined || v === null) return [];
    const out = [];
    for (const c of CLASSES) {
      const x = resolveResponsive(v, c);
      if (x === undefined || x === null) continue;
      out.push(prefix + '-' + c[0] + (conv ? conv(x) : String(x)));
    }
    return out;
  }
  function addClasses(el, list) { for (const c of list) el.classList.add(c); }
  const pxOrWord = (allowed) => (x) => (typeof x === 'number' ? 'px' : allowed.includes(String(x)) ? String(x) : allowed[0]);

  function decorate(el, c, scope, env) {
    if (typeof c.id === 'string') el.setAttribute('data-wv-id', c.id);
    if (c.label !== undefined && !el.hasAttribute('aria-label') && B[c.type] && !LABELLED.includes(c.type)) {
      scope.bind((ctx) => evalText(c.label, ctx), (t) => setAttr(el, 'aria-label', t || null));
    }
    const when = c.type === 'log' ? undefined : c.show; // a log's own show is how many lines it shows
    if (when !== undefined || c.hide !== undefined) {
      scope.bind((ctx) => (when === undefined || evalCond(when, ctx)) && !(c.hide !== undefined && evalCond(c.hide, ctx)), (vis) => setHidden(el, !vis));
    }
    if (env.inGrid) {
      addClasses(el, rc('wv-span', c.span, (x) => (x === 'full' ? 'full' : String(clamp(Math.round(num(x) || 1), 1, 6)))));
      addClasses(el, rc('wv-rspan', c.rowSpan, (x) => String(clamp(Math.round(num(x) || 1), 1, 6))));
    }
    if (env.inRow) {
      const W = ['auto', 'fill', '1fr', '2fr', '3fr', '4fr', '5fr', '6fr'];
      if (c.width !== undefined) {
        addClasses(el, rc('wv-w', c.width, pxOrWord(W)));
        for (const k of CLASSES) { const x = resolveResponsive(c.width, k); if (typeof x === 'number') el.style.setProperty('--wv-w-' + k[0], clamp(x, 24, 960) + 'px'); }
      }
      if (c.minWidth !== undefined) {
        for (const k of CLASSES) { const x = resolveResponsive(c.minWidth, k); if (typeof x === 'number') el.style.setProperty('--wv-minw-' + k[0], clamp(x, 0, 960) + 'px'); }
        el.classList.add('wv-minw');
      }
    }
  }
  // Inputs and buttons carry their label themselves.
  const LABELLED = ['button', 'choice', 'input', 'date', 'slider', 'switch', 'stepper', 'rating', 'color', 'file', 'draw', 'camera', 'mic', 'download'];

  // A row or split that stacks under a width of its own: one rule per width, made once for the page (the width is
  // a whole number from 240 to 1200, checked here as the lint does).
  const STACK_RULES = new Set();
  function stackRule(px) {
    const w = clamp(Math.round(num(px) || 600), 200, 1200);
    if (!STACK_RULES.has(w)) {
      STACK_RULES.add(w);
      let st = document.getElementById('wv-stack-rules');
      if (!st) { st = h('style', '', { id: 'wv-stack-rules' }); document.head.appendChild(st); }
      st.appendChild(document.createTextNode('@container (max-width: ' + (w - 0.02) + 'px) { .wv-sb-' + w + ' > .wv-row, .wv-sb-' + w + ' > .wv-split { --wv-stacked: 1; } .wv-sb-' + w + ' > .wv-row { flex-direction: column; align-items: stretch; } .wv-sb-' + w + ' > .wv-row > * { flex: 0 0 auto; width: auto; max-width: none; } .wv-sb-' + w + ' > .wv-split { grid-template-columns: minmax(0, 1fr); grid-template-areas: var(--wv-split-stack); } .wv-sb-' + w + ' > .wv-split > .wv-split__side { border-left: 0; border-right: 0; border-bottom: 1px solid var(--line); padding: 0 0 var(--s-3); } .wv-sb-' + w + ' > .wv-split.wv-split--last > .wv-split__side { border-bottom: 0; border-top: 1px solid var(--line); padding: var(--s-3) 0 0; } .wv-sb-' + w + ' > .wv-split > .wv-split__main { padding: 0; } }\n'));
    }
    return 'wv-sb-' + w;
  }
  /** The container box every layout component sits in: its options resolve by this box's width. */
  function box(inner, extra) {
    const b = h('div', 'wv-box' + (extra ? ' ' + extra : ''));
    b.appendChild(inner);
    return b;
  }
  const gaps = (el, v, dflt) => addClasses(el, rc('wv-gap', v === undefined ? dflt : v, (x) => String([0, 4, 8, 12, 16, 20, 24, 32].includes(x) ? x : dflt)));
  const aligns = (el, v, dflt) => addClasses(el, rc('wv-al', v === undefined ? dflt : v));

  B.stack = (c, scope, env) => {
    const s = h('div', 'wv-stack');
    gaps(s, c.gap, 12); aligns(s, c.align, 'stretch');
    kids(c.children, scope, Object.assign({}, env, { inGrid: false, inRow: false }), s);
    return box(s);
  };
  B.row = (c, scope, env) => {
    const r = h('div', 'wv-row' + (c.wrap === false ? ' wv-nowrap' : ''));
    gaps(r, c.gap, 8); aligns(r, c.align, 'center');
    addClasses(r, rc('wv-js', c.justify === undefined ? 'start' : c.justify));
    kids(c.children, scope, Object.assign({}, env, { inGrid: false, inRow: true }), r);
    return box(r, c.stackBelow !== undefined ? stackRule(c.stackBelow) : '');
  };
  B.grid = (c, scope, env) => {
    const g = h('div', 'wv-grid');
    gaps(g, c.gap, 8); aligns(g, c.align, 'stretch');
    // Columns with none given for narrow: a narrow grid auto-fits at its min, so small items sit side by side on a phone (owner, 20 Dec).
    const noNarrow = isObj(c.columns) && c.columns.narrow === undefined;
    if (c.columns !== undefined) addClasses(g, rc('wv-cols', c.columns, (x) => String(clamp(Math.round(num(x) || 1), 1, 6))).filter((k) => !(noNarrow && k.indexOf('wv-cols-n') === 0)).concat(noNarrow ? ['wv-cols-nauto'] : []));
    else g.classList.add('wv-cols-auto');
    if (c.columns === undefined || noNarrow) g.style.setProperty('--wv-min', clamp(num(c.min) || 140, 80, 480) + 'px');
    const kenv = Object.assign({}, env, { inGrid: true, inRow: false });
    if (c.items !== undefined && c.item) eachRows(scope, c, g, (rs) => build(c.item, rs, kenv), kenv);
    else kids(c.children, scope, kenv, g);
    if ((c.columns === undefined || noNarrow) && (c.item ? [c.item] : c.children || []).some((k) => isObj(k) && k.span !== undefined)) fitGrid(scope, c, g);
    return box(g);
  };
  /** An auto-fit grid with spans in it: its columns counted (gridColumns, as the other clients), since CSS alone cannot
   *  hold a span to a number of columns it does not tell. Again only when its width or its children change. */
  function fitGrid(scope, c, g) {
    if (typeof ResizeObserver !== 'function') return;
    let was = 0;
    const count = () => {
      if (!g.clientWidth) return;
      const shown = Array.from(g.children).filter((k) => !k.hidden).length;
      const n = gridColumns(g.clientWidth, { min: clamp(num(c.min) || 140, 80, 480), gap: c.gap, count: shown });
      if (n !== was) { was = n; g.style.setProperty('--wv-fit', String(n)); }
    };
    const ro = new ResizeObserver(count), mo = new MutationObserver(count);
    ro.observe(g); mo.observe(g, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
    g.classList.add('wv-fit');
    scope.on(() => { ro.disconnect(); mo.disconnect(); });
  }
  B.split = (c, scope, env) => {
    const sp = h('div', 'wv-split' + (c.side === 'end' ? ' wv-split--end' : '') + (c.sidebarAt === 'last' ? ' wv-split--last' : ''));
    addClasses(sp, rc('wv-sbw', c.sidebarWidth === undefined ? 240 : c.sidebarWidth, (x) => String([200, 240, 280, 320].includes(x) ? x : 240)));
    const kenv = Object.assign({}, env, { inGrid: false, inRow: false });
    const side = kids(c.sidebar, scope, kenv, h('div', 'wv-split__side wv-stack wv-gap-n12 wv-gap-m12 wv-gap-w12'));
    const main = kids(c.main, scope, kenv, h('div', 'wv-split__main wv-stack wv-gap-n12 wv-gap-m12 wv-gap-w12'));
    sp.appendChild(side); sp.appendChild(main);
    return box(sp, stackRule(c.stackBelow === undefined ? 600 : c.stackBelow));
  };
  B.divider = () => h('div', 'wv-divider', { role: 'separator' });

  B.section = (c, scope, env) => {
    const sec = h('section', 'wv-section');
    const head = h('div', 'wv-section__head');
    const body = h('div', 'wv-stack');
    gaps(body, c.gap, 12);
    let toggle = null;
    if (c.collapsible) {
      toggle = h('button', 'wv-section__toggle', { type: 'button', 'aria-expanded': 'true' });
      head.appendChild(toggle);
    }
    const into = toggle || head;
    if (c.icon) into.appendChild(icon(c.icon, 'wv-section__ic'));
    const t = text('span', 'wv-section__t'); into.appendChild(t);
    scope.bind((ctx) => evalText(c.title, ctx), (v) => setText(t, v));
    if (c.meta !== undefined) { const m = text('span', 'wv-section__meta'); into.appendChild(m); scope.bind((ctx) => evalText(c.meta, ctx), (v) => setText(m, v)); }
    if (toggle) toggle.appendChild(icon('chevron-down', 'wv-chev'));
    if (c.actions !== undefined) {
      const acts = h('div', 'wv-section__acts');
      kids(c.actions, scope, Object.assign({}, env, { inGrid: false, inRow: false, quiet: true }), acts);
      head.appendChild(acts);
    }
    sec.appendChild(head);
    kids(c.children, scope, Object.assign({}, env, { inGrid: false, inRow: false }), body);
    const holder = box(body, 'wv-section__body');
    sec.appendChild(holder);
    if (toggle) {
      const bound = typeof c.collapsed === 'string' ? c.collapsed : null;
      let local = c.collapsed === true;
      const show = (closed) => { setHidden(holder, closed); setAttr(toggle, 'aria-expanded', closed ? 'false' : 'true'); setClass(sec, 'is-collapsed', closed); };
      if (bound) scope.bind((ctx) => truthy(readPath(bound, ctx)), show); else show(local);
      scope.listen(toggle, 'click', () => {
        if (bound) keep(scope.M, bound, !truthy(readPath(bound, scope.ctx)), head);
        else { local = !local; show(local); }
      });
    }
    return sec;
  };

  // Tabs: the shared tabs over the shown tab's body; under 480 a segmented control when the labels fit (worked out
  // from the labels' length, never measured), else tabs that scroll sideways. A tab's body is built the first time it
  // shows; the others are hidden.
  let tabSeq = 0;
  B.tabs = (c, scope, env) => {
    const M = scope.M;
    const items = toList(c.items).filter(isObj);
    const wrap = h('div', 'wv-tabs');
    const id = 'wv-tabs-' + (++tabSeq);
    const key = typeof c.selected === 'string' ? c.selected : null;
    let local = 0;
    const fits = items.reduce((n, it) => n + [...String(typeof it.label === 'string' ? it.label : '')].length * 7 + 22, 4) <= 340;
    const bar = h('div', 'ds-tabs wv-tabs__bar', { role: 'tablist' });
    const seg = fits ? h('div', 'ds-seg wv-tabs__seg', { role: 'tablist' }) : null;
    const bodies = [], tabBtns = [], segBtns = [];
    const kenv = Object.assign({}, env, { inGrid: false, inRow: false });
    const select = (i) => { if (key) keep(M, key, i, seg || bar); else { local = i; show(i); } };
    items.forEach((it, i) => {
      const b = h('button', 'ds-tab', { type: 'button', role: 'tab', id: id + '-t' + i, 'aria-controls': id + '-p' + i });
      if (it.icon) b.appendChild(icon(it.icon));
      const l = text('span', 'wv-tab__l'); b.appendChild(l);
      let segL = null, segN = null;
      if (seg) { const sb = h('button', 'ds-seg__item', { type: 'button', role: 'tab' }); segL = text('span', 'wv-seg__l'); sb.appendChild(segL); scope.listen(sb, 'click', () => select(i)); seg.appendChild(sb); segBtns.push(sb); }
      scope.bind((ctx) => evalText(it.label, ctx), (v) => { setText(l, v); if (segL) setText(segL, v); });
      // A tab's count, mono --t3, in both forms (the tabs and the segmented control).
      if (it.count !== undefined) {
        const n = text('span', 'wv-tab__n'); b.appendChild(n);
        if (seg) { segN = text('span', 'wv-seg__n'); segBtns[i].appendChild(segN); }
        scope.bind((ctx) => toText(evalValue(it.count, ctx), ''), (v) => { setText(n, v); setHidden(n, !v); if (segN) { setText(segN, v); setHidden(segN, !v); } });
      }
      scope.listen(b, 'click', () => select(i));
      bar.appendChild(b); tabBtns.push(b);
      if (it.show !== undefined) scope.bind((ctx) => evalCond(it.show, ctx), (v) => { setHidden(b, !v); if (segBtns[i]) setHidden(segBtns[i], !v); });
      const p = h('div', 'wv-tabs__body', { role: 'tabpanel', id: id + '-p' + i, 'aria-labelledby': id + '-t' + i, hidden: true });
      bodies.push({ el: p, built: false, it });
    });
    for (const b of [bar, seg]) if (b) roving(b);
    const show = (raw) => {
      const i = clamp(Math.round(num(raw) || 0), 0, Math.max(0, items.length - 1));
      bodies.forEach((b, j) => {
        const on = j === i;
        if (on && !b.built) { b.built = true; kids(b.it.view, scope, kenv, b.el); }
        setHidden(b.el, !on);
        setAttr(tabBtns[j], 'aria-selected', on ? 'true' : 'false'); setAttr(tabBtns[j], 'tabindex', on ? '0' : '-1');
        if (segBtns[j]) { setAttr(segBtns[j], 'aria-selected', on ? 'true' : 'false'); setAttr(segBtns[j], 'aria-checked', on ? 'true' : 'false'); setAttr(segBtns[j], 'tabindex', on ? '0' : '-1'); }
      });
    };
    wrap.appendChild(bar); if (seg) { wrap.appendChild(seg); wrap.classList.add('wv-tabs--fits'); }
    for (const b of bodies) wrap.appendChild(b.el);
    if (key) scope.bind((ctx) => readPath(key, ctx), (v) => show(v === undefined ? 0 : v)); else show(local);
    return box(wrap);
  };

  B.accordion = (c, scope, env) => {
    const items = toList(c.items).filter(isObj);
    const acc = h('div', 'wv-acc');
    const kenv = Object.assign({}, env, { inGrid: false, inRow: false });
    const rows = [];
    const set = (row, open) => {
      if (open && !row.built) { row.built = true; kids(row.it.view, scope, kenv, row.inner); }
      setHidden(row.body, !open); setAttr(row.head, 'aria-expanded', open ? 'true' : 'false'); setClass(row.el, 'is-open', open);
      row.open = open;
    };
    items.forEach((it, i) => {
      const el = h('div', 'wv-acc__it');
      const head = h('button', 'wv-acc__head', { type: 'button', 'aria-expanded': 'false' });
      const words = h('span', 'wv-acc__words');
      const t = text('span', 'wv-acc__t'); words.appendChild(t);
      scope.bind((ctx) => evalText(it.title, ctx), (v) => setText(t, v));
      if (it.sub !== undefined) { const s = text('span', 'wv-acc__sub'); words.appendChild(s); scope.bind((ctx) => evalText(it.sub, ctx), (v) => setText(s, v)); }
      head.appendChild(words); head.appendChild(icon('chevron-down', 'wv-chev'));
      const inner = h('div', 'wv-stack wv-gap-n12 wv-gap-m12 wv-gap-w12');
      const body = box(inner, 'wv-acc__body'); body.hidden = true;
      el.appendChild(head); el.appendChild(body); acc.appendChild(el);
      const row = { el, head, body, inner, it, built: false, open: false };
      rows.push(row);
      if (it.show !== undefined) scope.bind((ctx) => evalCond(it.show, ctx), (v) => setHidden(el, !v));
      scope.listen(head, 'click', () => {
        const open = !row.open;
        if (open && !c.multiple) for (const r of rows) if (r !== row && r.open) set(r, false);
        set(row, open);
      });
      if (it.open) set(row, true);
    });
    return acc;
  };

  B.card = (c, scope, env) => {
    const M = scope.M;
    const card = h('div', 'ds-card wv-card' + (env.card ? ' wv-card--nested' : '') + (c.density === 'compact' ? ' wv-compact' : ''));
    const kenv = Object.assign({}, env, { inGrid: false, inRow: false, card: true });
    const hd = c.header;
    if (isObj(hd) && hd.type === undefined) {
      const head = h('div', 'wv-card__head');
      if (hd.icon) head.appendChild(icon(hd.icon, 'wv-card__ic'));
      const t = text('span', 'wv-card__t'); head.appendChild(t);
      scope.bind((ctx) => evalText(hd.title, ctx), (v) => setText(t, v));
      if (hd.meta !== undefined) { const m = text('span', 'wv-card__meta'); head.appendChild(m); scope.bind((ctx) => evalText(hd.meta, ctx), (v) => setText(m, v)); }
      if (hd.actions !== undefined) head.appendChild(kids(hd.actions, scope, Object.assign({}, kenv, { quiet: true }), h('div', 'wv-card__acts')));
      card.appendChild(head);
    } else if (hd !== undefined) {
      card.appendChild(kids(hd, scope, kenv, h('div', 'wv-card__head wv-card__head--own')));
    }
    const inner = h('div', 'wv-stack');
    gaps(inner, c.gap, 12);
    kids(c.body !== undefined ? c.body : c.children, scope, kenv, inner);
    card.appendChild(box(inner, 'wv-card__body'));
    if (c.footer !== undefined) card.appendChild(kids(c.footer, scope, Object.assign({}, kenv, { inRow: true }), h('div', 'wv-card__foot')));
    if (c.clickable && c.action !== undefined) {
      card.classList.add('ds-card--click');
      card.setAttribute('role', 'button'); card.setAttribute('tabindex', '0');
      const go = (e) => { if (e.target !== card && e.target.closest('button, a, input, select, textarea, label')) return; runActions(M, scope, c.action, { press: true, el: card }).then((r) => showFailure(card, r)); };
      scope.listen(card, 'click', go);
      scope.listen(card, 'keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === card) { e.preventDefault(); go(e); } });
    }
    return card;
  };

  /** A failed action under what was pressed: the alert line, gone on the next press. */
  function showFailure(el, r, again) {
    const next = el.nextElementSibling;
    if (next && next.classList.contains('wv-fail')) next.remove();
    if (!r || r.ok !== false || !el.parentNode) return;
    const a = alertLine('bad', r.line || 'Could not do that: ' + r.error, again ? 'Retry' : '', again);
    a.classList.add('wv-fail');
    el.parentNode.insertBefore(a, el.nextSibling);
  }
  /** A tab, a fold or a calendar's day kept under a key: one that was not saved says so under el, as a field does. */
  function keep(M, path, value, el) {
    const mine = el.wvKept = (el.wvKept || 0) + 1;
    return setKey(M, path, value).then((r) => {
      if (mine === el.wvKept) showFailure(el, r && r.ok === false ? { ok: false, line: CHECK.notSaved(r.error) } : r, () => keep(M, path, value, el));
      return r;
    });
  }

  // ─── Lists from data: rows patched by key ──────────────────────────────

  const fmt = (v, f, ctx) => format(v, f || '', { now: ctx.now, utc: ctx.utc });
  /** The rows of c.items (a path or a list) into container, by c.key (else position). opts: { list(ctx) to give the
   * rows another way, empty (words when there are none), limit, objects (an object's entries as { key, value }) }. */
  function eachRows(scope, c, container, makeRow, env, opts) {
    opts = opts || {};
    const M = scope.M;
    const rows = new Map();
    let more = null, none = null;
    const read = opts.list || ((ctx) => {
      const v = Array.isArray(c.items) ? c.items : typeof c.items === 'string' ? readPath(c.items, ctx) : undefined;
      if (Array.isArray(v)) return v;
      if (opts.objects && isObj(v)) return Object.keys(v).map((k) => ({ key: k, value: v[k] }));
      return [];
    });
    const keyField = typeof c.key === 'string' ? c.key : opts.key;
    scope.bind(read, (list) => {
      list = Array.isArray(list) ? list : [];
      const limit = Math.min(DRAWN_ITEMS, opts.limit ? opts.limit() : DRAWN_ITEMS);
      const shown = list.slice(0, limit);
      const seen = new Set();
      let cursor = container.firstChild;
      if (none && cursor === none) cursor = cursor.nextSibling;
      shown.forEach((row, i) => {
        let k = keyField && isObj(row) && row[keyField] !== undefined && row[keyField] !== null ? 'k:' + String(row[keyField]) : 'i:' + i;
        if (seen.has(k)) k += '#' + i;
        seen.add(k);
        let r = rows.get(k);
        const j = keyOf(row);
        if (r) {
          if (r.json !== j || r.scope.ctx.index !== i) { r.scope.ctx.row = row; r.scope.ctx.index = i; r.json = j; r.scope.rerun(); }
        } else {
          const rs = scope.child(makeCtx(M, row, i));
          r = { scope: rs, el: makeRow(rs, row, i), json: j };
          rows.set(k, r);
        }
        if (r.el) { if (cursor === r.el) cursor = cursor.nextSibling; else container.insertBefore(r.el, cursor); }
      });
      for (const [k, r] of rows) if (!seen.has(k)) { r.scope.dispose(); if (r.el && r.el.parentNode) r.el.parentNode.removeChild(r.el); rows.delete(k); }
      const rest = list.length - shown.length;
      if (rest > 0 && !opts.noMore) {
        if (!more) more = text('div', 'wv-more');
        setText(more, 'and ' + rest + ' more');
        if (container.lastChild !== more) container.appendChild(more);
      } else if (more && more.parentNode) more.parentNode.removeChild(more);
      const wantNone = !list.length && opts.empty !== false;
      if (wantNone) {
        if (!none) { none = text('div', 'wv-none'); scope.bind((ctx) => (c.empty !== undefined ? evalText(c.empty, ctx) : 'Nothing to show'), (t) => setText(none, t)); }
        if (none.parentNode !== container) container.insertBefore(none, container.firstChild);
      } else if (none && none.parentNode) none.parentNode.removeChild(none);
      if (opts.after) opts.after(list, shown);
    });
  }

  // ─── Content ───────────────────────────────────────────────────────────

  const toneCls = (prefix, t) => prefix + '--' + tone(t);
  function bindTone(scope, el, prefix, spec, dflt) {
    let last = '';
    scope.bind((ctx) => resolveTone(spec, ctx, dflt || 'default'), (t) => { const c = prefix + '--' + tone(t); if (c !== last) { if (last) el.classList.remove(last); el.classList.add(c); last = c; } });
  }
  B.text = (c, scope) => {
    const el = h('div', 'wv-text wv-size-' + (['sm', 'md', 'lg'].includes(c.size) ? c.size : 'md') + (c.mono ? ' wv-mono' : '') + ' wv-ta-' + (c.align || 'start'));
    if (c.lines) { el.classList.add('wv-clamp'); el.style.setProperty('--wv-lines', String(clamp(Math.round(num(c.lines) || 1), 1, 12))); }
    bindTone(scope, el, 'wv-tone', c.tone);
    scope.bind((ctx) => evalText(c.text, ctx), (t) => setText(el, t));
    return el;
  };
  B.heading = (c, scope) => {
    const lv = ['lg', 'md', 'label'].includes(c.level) ? c.level : 'md';
    const el = h('div', 'wv-h wv-h--' + lv, { role: 'heading', 'aria-level': lv === 'lg' ? '2' : '3' });
    const t = text('span', 'wv-h__t'); el.appendChild(t);
    scope.bind((ctx) => evalText(c.text, ctx), (v) => setText(t, v));
    if (c.meta !== undefined) { const m = text('span', 'wv-h__meta'); el.appendChild(m); scope.bind((ctx) => evalText(c.meta, ctx), (v) => setText(m, v)); }
    return el;
  };
  B.icon = (c, scope) => {
    const el = icon(c.name, 'wv-icon wv-icon--' + ([13, 14, 15, 18, 20].includes(num(c.size)) ? num(c.size) : 14));
    // One tone class: a tone bound to data sets its own (and swaps it); a fixed one, or none, is set here.
    if (isObj(c.tone)) bindTone(scope, el, 'wv-tone', c.tone);
    else el.classList.add('wv-tone--' + tone(typeof c.tone === 'string' ? c.tone : 'default'));
    return el;
  };
  B.badge = (c, scope) => {
    const el = h('span', 'wv-badge');
    if (c.dot) el.appendChild(h('span', 'wv-badge__dot'));
    const t = text('span', 'wv-badge__t'); el.appendChild(t);
    bindTone(scope, el, 'wv-badge', c.tone);
    scope.bind((ctx) => evalText(c.text, ctx), (v) => setText(t, v));
    return el;
  };
  B.alert = (c, scope) => {
    const tn = ['bad', 'warn', 'info'].includes(c.tone) ? c.tone : 'info';
    const el = h('div', 'ds-alert wv-alert wv-alert--' + tn, { role: tn === 'info' ? 'status' : 'alert' });
    el.appendChild(icon(tn === 'info' ? 'info' : 'alert-triangle', 'ds-alert__ic'));
    const t = text('span', 'ds-alert__t'); el.appendChild(t);
    scope.bind((ctx) => evalText(c.text, ctx), (v) => setText(t, v));
    if (c.action !== undefined) el.appendChild(actButton(scope, c.actionLabel !== undefined ? c.actionLabel : 'Open', c.action, 'ds-alert__act'));
    return el;
  };
  B.empty = (c, scope) => {
    const el = h('div', 'wv-empty');
    if (c.icon) el.appendChild(icon(c.icon, 'wv-empty__ic'));
    const t = text('div', 'wv-empty__t'); el.appendChild(t);
    scope.bind((ctx) => evalText(c.text, ctx), (v) => setText(t, v));
    if (c.action !== undefined) el.appendChild(actButton(scope, c.actionLabel !== undefined ? c.actionLabel : 'Open', c.action));
    return el;
  };
  /** A busy button's words: its first word's -ing form ("Send" to "Sending…", "Save report" to "Saving…"), as the
   *  design system's Button says and as Android's busyLabel writes it, rule for rule. */
  // The verbs whose last consonant doubles (a stressed short last syllable): a list, as Android's, never a guess.
  const DOUBLED = ['run', 'stop', 'get', 'set', 'put', 'plan', 'ship', 'drop', 'chat', 'log', 'tag', 'submit', 'commit', 'begin', 'admit', 'permit', 'forget', 'upset'];
  function busyLabel(label) {
    const w = String(label == null ? '' : label).trim().split(' ')[0];
    if (!w) return 'Working…';
    const low = w.toLowerCase();
    const ing = DOUBLED.includes(low) ? w + w[w.length - 1] + 'ing'
      : low.endsWith('ie') ? w.slice(0, -2) + 'ying'
      : low.endsWith('e') && !low.endsWith('ee') && low.length > 2 ? w.slice(0, -1) + 'ing'
      : w + 'ing';
    return ing + '…';
  }
  /** Busy on or off: the spinner takes the icon's place (ds.css) and the label reads its -ing word until it ends. */
  function setBusy(b, t, on) {
    if (on) {
      if (b.getAttribute('aria-busy') !== 'true') { b._wvLabel = t.textContent; setText(t, busyLabel(t.textContent)); }
      setAttr(b, 'aria-busy', 'true'); setAttr(b, 'aria-disabled', 'true');
    } else if (b.getAttribute('aria-busy') === 'true') {
      setAttr(b, 'aria-busy', null); setAttr(b, 'aria-disabled', null);
      if (b._wvLabel !== undefined) { setText(t, b._wvLabel); b._wvLabel = undefined; }
    }
  }
  /** A busy button takes no second press, from a pointer or the keyboard. */
  const isBusy = (b) => b.getAttribute('aria-busy') === 'true';
  /** The label's binding while busy keeps the -ing word and remembers the new label for afterwards. */
  function busyAware(b, t) {
    return (v) => { if (b.getAttribute('aria-busy') === 'true') { b._wvLabel = v; setText(t, busyLabel(v)); } else setText(t, v); };
  }
  /** A small default button that runs actions, busy while they run, a failure under it. */
  function actButton(scope, label, action, cls) {
    const b = button('', { cls });
    const t = text('span', 'wv-btn__t'); b.appendChild(spinner()); b.appendChild(t);
    scope.bind((ctx) => evalText(label, ctx), busyAware(b, t));
    scope.listen(b, 'click', (e) => {
      e.stopPropagation();
      if (isBusy(b)) return;
      setBusy(b, t, true);
      runActions(scope.M, scope, action, { press: true, el: b }).then((r) => { setBusy(b, t, false); showFailure(b, r); });
    });
    return b;
  }

  B.metric = (c, scope, env) => {
    const el = h('div', 'wv-metric wv-ta-' + (c.align || 'start') + (c.labelAt === 'bottom' ? ' wv-metric--lb' : '') + (c.icon && c.iconAt === 'top' ? ' wv-metric--it' : ''));
    for (const k of CLASSES) el.classList.add('wv-msz-' + k[0] + metricSize(c.size, { width: S.widthClasses[k], inGrid: !!env.inGrid }));
    const words = h('div', 'wv-metric__words');
    const top = !!c.icon && c.iconAt === 'top';
    if (top) el.appendChild(icon(c.icon, 'wv-metric__ic'));
    // Otherwise the icon sits on the label's line (gap 8), so the value, its sub and its spark start on the metric's
    // edge with or without an icon and a column of metrics lines up, as on Android; an empty label hides the line.
    if (c.label !== undefined || (c.icon && !top)) {
      const l = h('div', 'wv-metric__l');
      const ic = c.icon && !top;
      if (ic) l.appendChild(icon(c.icon, 'wv-metric__ic'));
      const lt = text('span', 'wv-metric__lt'); l.appendChild(lt);
      words.appendChild(l);
      // An icon with no label keeps its line.
      scope.bind((ctx) => evalText(c.label, ctx), (v) => { setText(lt, v); setHidden(l, !lt.textContent && !ic); });
    }
    const line = h('div', 'wv-metric__line');
    const v = text('span', 'wv-metric__v');
    bindTone(scope, v, 'wv-tone', c.tone);
    line.appendChild(v);
    scope.bind((ctx) => { const x = evalValue(c.value, ctx); return typeof c.value === 'string' && c.value.includes('{{') ? x : fmt(x, c.format, ctx); }, (t) => setText(v, t));
    if (isObj(c.delta)) {
      const d = text('span', 'wv-metric__d'); line.appendChild(d);
      let last = '';
      // --ok the good way, --bad the bad way, --t2 when the widget names no way; no delta beside a missing value.
      scope.bind((ctx) => {
        const x = num(evalValue(c.delta.value, ctx));
        const v0 = evalValue(c.value, ctx);
        if (x === null || v0 === undefined || v0 === null || v0 === '' || v0 === '–') return { t: '', cls: 'wv-delta--n' };
        const way = c.delta.good === 'down' || c.delta.good === 'up' ? c.delta.good : null;
        const good = way === 'down' ? x < 0 : x > 0;
        return { t: (x > 0 ? '+' : '') + fmt(x, c.delta.format, ctx), cls: x === 0 || !way ? 'wv-delta--n' : good ? 'wv-delta--good' : 'wv-delta--bad' };
      }, (r) => { setText(d, r.t); setHidden(d, !r.t); if (r.cls !== last) { if (last) d.classList.remove(last); d.classList.add(r.cls); last = r.cls; } });
    }
    words.appendChild(line);
    if (c.sub !== undefined) { const s = text('div', 'wv-metric__sub'); words.appendChild(s); scope.bind((ctx) => evalText(c.sub, ctx), (t) => setText(s, t)); }
    if (isObj(c.spark)) words.appendChild(spark(scope, { values: c.spark.values }, 'wv-metric__spark'));
    el.appendChild(words);
    return el;
  };

  B.kv = (c, scope) => {
    const el = h('div', 'wv-kv');
    addClasses(el, rc('wv-kvc', c.columns === undefined ? 1 : c.columns, (x) => (num(x) === 2 ? '2' : '1')));
    if (typeof c.keyWidth === 'number') el.style.setProperty('--wv-kw', clamp(c.keyWidth, 80, 240) + 'px');
    const row = (rs, pair) => {
      const r = h('div', 'wv-kv__row');
      const k = text('div', 'wv-kv__k'), v = text('div', 'wv-kv__v');
      r.appendChild(k); r.appendChild(v);
      rs.bind((ctx) => evalText(pair.key !== undefined ? pair.key : '{{row.key}}', ctx), (t) => setText(k, t));
      rs.bind((ctx) => {
        const x = pair.value !== undefined ? evalValue(pair.value, ctx) : ctx.row ? ctx.row.value : undefined;
        const f = pair.format || c.format;
        const t = typeof pair.value === 'string' && pair.value.includes('{{') ? x : fmt(x, f, ctx);
        return { t, mono: pair.mono !== undefined ? !!pair.mono : typeof x === 'number' };
      }, (o) => { setText(v, o.t); setClass(v, 'wv-mono', o.mono); });
      return r;
    };
    if (Array.isArray(c.pairs)) {
      for (const p of c.pairs) if (isObj(p)) el.appendChild(row(scope, p));
    } else if (c.items !== undefined) eachRows(scope, c, el, (rs) => row(rs, {}), null, { objects: true, key: 'key' });
    return el;
  };

  B.list = (c, scope, env) => {
    const M = scope.M;
    const el = h('div', 'wv-list' + (c.dense ? ' wv-list--dense' : ''), { role: 'list' });
    eachRows(scope, c, el, (rs) => {
      const act = c.action !== undefined;
      const r = h(act ? 'button' : 'div', 'wv-li' + (act ? ' wv-li--click' : '') + (c.item ? ' wv-li--own' : ''), act ? { type: 'button', role: 'listitem' } : { role: 'listitem' });
      if (c.item) { const own = build(c.item, rs, Object.assign({}, env, { inGrid: false, inRow: false })); if (own) r.appendChild(own); }
      else {
        if (c.dot !== undefined) { const d = h('span', 'ds-dot wv-li__dot'); r.appendChild(d); bindTone(rs, d, 'wv-dot', c.dot); }
        else if (c.icon) r.appendChild(icon(c.icon, 'wv-li__ic'));
        const words = h('span', 'wv-li__words');
        const t = text('span', 'wv-li__t'); words.appendChild(t);
        rs.bind((ctx) => evalText(c.title !== undefined ? c.title : '{{row}}', ctx), (v) => setText(t, v));
        if (c.sub !== undefined) {
          const s = text('span', 'wv-li__sub'); words.appendChild(s);
          rs.bind((ctx) => evalText(c.sub, ctx), (v) => { setText(s, v); setHidden(s, !v); setClass(r, 'wv-li--2', !!v); });
        }
        r.appendChild(words);
        if (c.value !== undefined) { const v = text('span', 'wv-li__v'); r.appendChild(v); rs.bind((ctx) => evalText(c.value, ctx), (x) => setText(v, x)); }
      }
      if (c.selected !== undefined) rs.bind((ctx) => evalCond(c.selected, ctx), (on) => { setClass(r, 'is-on', on); setAttr(r, 'aria-current', on ? 'true' : null); });
      if (act) rs.listen(r, 'click', (e) => { if (e.target.closest('.wv-li--own button:not(.wv-li)')) return; runActions(M, rs, c.action, { press: true, el: r }).then((x) => showFailure(r, x)); });
      return r;
    }, env, {});
    return el;
  };

  // ─── Table ─────────────────────────────────────────────────────────────

  function cellText(row, col, ctx) {
    const v = isObj(row) ? row[col.key] : undefined;
    return v === undefined || v === null ? '' : fmt(v, col.format, ctx);
  }
  let tableSeq = 0;
  B.table = (c, scope, env) => {
    const M = scope.M;
    const cols = toList(c.columns).filter((x) => isObj(x) && typeof x.key === 'string');
    const narrowCols = cols.filter((x) => x.narrow !== false);
    const asList = (c.narrowAs || 'list') === 'list' && narrowCols.length > 3;
    const wrap = h('div', 'wv-table' + (asList ? ' wv-table--l' : ''));
    const st = { by: isObj(c.sort) ? c.sort.by : null, order: isObj(c.sort) && c.sort.order === 'desc' ? 'desc' : 'asc', q: null, all: false, v: 0 };
    const tkey = 'state:$table-' + (++tableSeq);
    const tick = () => { st.v++; scope.M.changed([tkey]); };
    const ctl = {
      sortBy(by, order) {
        if (order === 'toggle' || !order) st.order = st.by === by && st.order === 'asc' ? 'desc' : 'asc'; else st.order = order === 'desc' ? 'desc' : 'asc';
        st.by = by; tick();
      },
      filterBy(q) { st.q = q; tick(); },
      rows: [], cols,
      shownCols() { return wrap.clientWidth && widthClass(wrap.clientWidth) === 'narrow' ? narrowCols : cols; },
    };
    if (typeof c.id === 'string') M.tables[c.id] = ctl;
    // The rows as shown, filtered and sorted once for the table, its list and its count: the same rows (by identity),
    // the same filter and the same sort give the last answer again (the reads still note what the view depends on).
    let memo = null;
    const view = (ctx) => {
      if (TRACK) TRACK.add(tkey);
      const raw = Array.isArray(c.items) ? c.items : readPath(c.items, ctx);
      const q = String(st.q !== null ? st.q : c.filter !== undefined ? toText(readPath(c.filter, ctx), '') : '').trim().toLowerCase();
      if (memo && memo.raw === raw && memo.q === q && memo.v === st.v && memo.now === ctx.now) return memo.list;
      const list = sorted(raw, q, ctx);
      memo = { raw, q, v: st.v, now: ctx.now, list };
      return list;
    };
    const sorted = (raw, q, ctx) => {
      let list = Array.isArray(raw) ? raw.slice() : [];
      if (q) list = list.filter((r) => cols.some((col) => cellText(r, col, ctx).toLowerCase().includes(q)));
      if (st.by) {
        const by = st.by, dir = st.order === 'desc' ? -1 : 1;
        list = list.map((r, i) => [r, i]).sort((a, b) => {
          const x = isObj(a[0]) ? a[0][by] : undefined, y = isObj(b[0]) ? b[0][by] : undefined;
          const nx = num(x), ny = num(y);
          let d;
          if (x === undefined || x === null) d = (y === undefined || y === null) ? 0 : 1;
          else if (y === undefined || y === null) d = -1;
          else if (nx !== null && ny !== null) d = (nx - ny) * dir;
          else d = String(x).localeCompare(String(y)) * dir;
          return d || a[1] - b[1];
        }).map((p) => p[0]);
      }
      return list;
    };
    const scroller = h('div', 'wv-tscroll');
    const table = h('table', 'wv-t');
    const thead = h('thead'), hr = h('tr');
    const heads = [];
    cols.forEach((col) => {
      const th = h('th', 'wv-t__h wv-ta-' + (col.align || 'start') + (col.narrow === false ? ' wv-t__wide' : ''), { scope: 'col' });
      if (typeof col.width === 'number') th.style.width = clamp(col.width, 24, 960) + 'px';
      const label = (ctx) => evalText(col.label !== undefined ? col.label : col.key, ctx);
      if (c.sortable) {
        const b = h('button', 'wv-t__sort', { type: 'button' });
        const l = text('span'); b.appendChild(l); b.appendChild(icon('chevron-down', 'wv-t__chev'));
        scope.bind(label, (t) => setText(l, t));
        scope.listen(b, 'click', () => ctl.sortBy(col.key, 'toggle'));
        th.appendChild(b);
      } else { const l = text('span'); th.appendChild(l); scope.bind(label, (t) => setText(l, t)); }
      heads.push([th, col]);
      hr.appendChild(th);
    });
    scope.bind(() => { if (TRACK) TRACK.add(tkey); return st.by + ':' + st.order + ':' + st.v; }, () => {
      for (const [th, col] of heads) { const on = st.by === col.key; setClass(th, 'is-sorted', on); setClass(th, 'is-desc', on && st.order === 'desc'); setAttr(th, 'aria-sort', on ? (st.order === 'desc' ? 'descending' : 'ascending') : null); }
    });
    thead.appendChild(hr); table.appendChild(thead);
    const tbody = h('tbody');
    table.appendChild(tbody); scroller.appendChild(table); wrap.appendChild(scroller);
    const list = asList ? h('div', 'wv-list wv-tlist', { role: 'list' }) : null;
    if (list) wrap.appendChild(list);
    const act = c.action !== undefined;
    const limit = () => (c.limit && !st.all ? clamp(Math.round(num(c.limit) || DRAWN_ITEMS), 1, DRAWN_ITEMS) : DRAWN_ITEMS);
    const all = h('button', 'ds-btn ds-btn--sm ds-btn--ghost wv-t__all', { type: 'button', hidden: true });
    scope.listen(all, 'click', () => { st.all = true; tick(); });
    const cell = (rs, col, into) => {
      if (isObj(col.cell)) { const own = build(col.cell, rs, Object.assign({}, env, { inGrid: false, inRow: false })); if (own) into.appendChild(own); return; }
      rs.bind((ctx) => fmt(isObj(ctx.row) ? ctx.row[col.key] : undefined, col.format, ctx), (t) => setText(into, t));
      rs.bind((ctx) => typeof (isObj(ctx.row) ? ctx.row[col.key] : undefined) === 'number', (m) => setClass(into, 'wv-mono', m));
    };
    eachRows(scope, c, tbody, (rs) => {
      const tr = h('tr', 'wv-t__r' + (act ? ' wv-t__r--click' : ''), act ? { tabindex: '0' } : null);
      cols.forEach((col, i) => {
        const td = h('td', 'wv-t__c wv-ta-' + (col.align || 'start') + (i === 0 ? ' wv-t__c--first' : '') + (col.narrow === false ? ' wv-t__wide' : ''));
        cell(rs, col, td); tr.appendChild(td);
      });
      if (c.selected !== undefined) rs.bind((ctx) => evalCond(c.selected, ctx), (on) => setClass(tr, 'is-on', on));
      if (act) {
        const go = (e) => { if (e.target.closest('button, a, input')) return; runActions(M, rs, c.action, { press: true, el: tr }).then((x) => showFailure(table, x)); };
        rs.listen(tr, 'click', go);
        rs.listen(tr, 'keydown', (e) => { if (e.key === 'Enter') go(e); });
      }
      return tr;
    }, env, { list: view, limit, noMore: true, empty: false, after: (all2) => { ctl.rows = all2; } });
    // The list form is built the first time the table is narrow (its own width, read once a change), never before.
    const buildList = () => {
      eachRows(scope, c, list, (rs) => {
        const r = h(act ? 'button' : 'div', 'wv-li' + (act ? ' wv-li--click' : ''), act ? { type: 'button', role: 'listitem' } : { role: 'listitem' });
        const first = narrowCols[0], last = narrowCols[narrowCols.length - 1], mid = narrowCols.slice(1, -1);
        const words = h('span', 'wv-li__words');
        const t = h('span', 'wv-li__t'); cell(rs, first, t); words.appendChild(t);
        const sub = h('span', 'wv-li__sub wv-tlist__sub');
        mid.forEach((col) => { const p = h('span', 'wv-tlist__part'); cell(rs, col, p); sub.appendChild(p); });
        words.appendChild(sub); r.appendChild(words); r.classList.add('wv-li--2');
        const v = h('span', 'wv-li__v'); cell(rs, last, v); r.appendChild(v);
        if (act) rs.listen(r, 'click', (e) => { if (e.target.closest('.wv-li__v button, .wv-li__t button')) return; runActions(M, rs, c.action, { press: true, el: r }).then((x) => showFailure(list, x)); });
        return r;
      }, env, { list: view, limit, noMore: true, empty: false });
    };
    if (list) {
      if (typeof ResizeObserver !== 'function') buildList();
      else {
        const ro = new ResizeObserver(() => { const w = wrap.clientWidth; if (w && widthClass(w) === 'narrow') { ro.disconnect(); buildList(); } });
        ro.observe(wrap); scope.on(() => ro.disconnect());
      }
    }
    const none = text('div', 'wv-none', ''); none.hidden = true; wrap.appendChild(none);
    scope.bind((ctx) => { const n = view(ctx).length; return { n, cap: limit(), words: c.empty !== undefined ? evalText(c.empty, ctx) : 'Nothing to show' }; }, (o) => {
      setHidden(none, o.n > 0); setText(none, o.words); setHidden(table, o.n === 0); if (list) setHidden(list, o.n === 0);
      setHidden(all, !(o.n > o.cap)); setText(all, 'Show all ' + o.n);
    });
    wrap.appendChild(all);
    return wrap;
  };
  /** A table's rows as shown (filtered and sorted), its visible columns: CSV (RFC 4180, \r\n, no BOM) or JSON. */
  function tableExport(M, ctl, as) {
    const cols = ctl.shownCols();
    const ctx = makeCtx(M);
    if (as === 'json') return JSON.stringify(ctl.rows.map((r) => { const o = {}; for (const col of cols) o[col.key] = isObj(r) ? (r[col.key] === undefined ? null : r[col.key]) : null; return o; }), null, 2);
    // A cell a spreadsheet would run as a formula (=, +, -, @, a tab or a return first) starts with ' instead; a figure
    // ("-4", "+12%", "-$1,250.00") is a figure and stays as it is.
    const safe = (s) => (/^[=+\-@\t\r]/.test(s) && !/^[+-]?[$€£]?\d[\d,]*(\.\d+)?\s?(%|[kMBT]|[KMGTP]?B)?$/.test(s) ? "'" + s : s);
    const q = (s0) => { const s = safe(s0); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const lines = [cols.map((col) => q(evalText(col.label !== undefined ? col.label : col.key, ctx))).join(',')];
    for (const r of ctl.rows) lines.push(cols.map((col) => q(cellText(r, col, ctx))).join(','));
    return lines.join('\r\n') + '\r\n';
  }

  // ─── Progress: bar, segmented, ring, gauge, steps ──────────────────────

  function progressValue(c, ctx) {
    const v = num(evalValue(c.value, ctx));
    const max = c.max === undefined ? 100 : num(evalValue(c.max, ctx)) || 100;
    const pct = v === null ? 0 : clamp(v / max * 100, 0, 100);
    const shown = v === null ? '–' : c.format ? fmt(v, c.format, ctx) : format(pct, 'pct');
    return { v, max, pct, shown };
  }
  const STEP_MARK = { done: 'check', failed: 'x' };
  B.progress = (c, scope) => {
    const kind = ['bar', 'segmented', 'ring', 'gauge', 'steps'].includes(c.kind) ? c.kind : 'bar';
    const size = ['sm', 'md', 'lg'].includes(c.size) ? c.size : 'md';
    const el = h('div', 'wv-prog wv-prog--' + kind + ' wv-prog--' + size + (c.labelAt === 'start' ? ' wv-prog--ls' : ''));
    if (kind === 'steps') return progressSteps(c, scope, el);
    const fillTone = (node) => bindTone(scope, node, 'wv-fill', c.tone);
    let label = null, value = null;
    if (c.label !== undefined || c.showValue !== false) {
      const top = h('div', 'wv-prog__top');
      if (c.label !== undefined) { label = text('span', 'wv-prog__l'); top.appendChild(label); scope.bind((ctx) => evalText(c.label, ctx), (t) => setText(label, t)); }
      if (c.showValue !== false && kind !== 'ring') { value = text('span', 'wv-prog__v'); top.appendChild(value); }
      if (kind === 'bar' || kind === 'segmented') el.appendChild(top);
      else if (label && kind === 'ring') el.appendChild(label);
    }
    if (kind === 'bar') {
      const track = h('div', 'wv-prog__track', { role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100' });
      const fill = h('div', 'wv-prog__fill'); fillTone(fill); track.appendChild(fill);
      if (c.target !== undefined) { const t = h('div', 'wv-prog__target'); track.appendChild(t); scope.bind((ctx) => { const p = progressValue({ value: c.target, max: c.max }, ctx); return p.v === null ? null : p.pct; }, (p) => { setHidden(t, p === null); if (p !== null) t.style.left = p + '%'; }); }
      el.appendChild(track);
      scope.bind((ctx) => progressValue(c, ctx), (p) => { fill.style.width = p.pct + '%'; setAttr(track, 'aria-valuenow', Math.round(p.pct)); if (value) setText(value, p.shown); });
      return el;
    }
    if (kind === 'segmented') {
      const n = clamp(Math.round(num(c.segments) || 10), 2, 40);
      const track = h('div', 'wv-prog__segs', { role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100' });
      const cells = [];
      for (let i = 0; i < n; i++) { const s = h('span', 'wv-prog__seg'); track.appendChild(s); cells.push(s); }
      fillTone(track);
      el.appendChild(track);
      scope.bind((ctx) => progressValue(c, ctx), (p) => { const k = Math.round(p.pct / 100 * n); cells.forEach((s, i) => setClass(s, 'is-on', i < k)); setAttr(track, 'aria-valuenow', Math.round(p.pct)); if (value) setText(value, p.shown); });
      return el;
    }
    if (kind === 'ring') {
      const S = size === 'sm' ? 24 : size === 'lg' ? 64 : 40, W = 4, R = (S - W) / 2, L = 2 * Math.PI * R;
      const fig = h('div', 'wv-ring', { role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100' });
      const g = sv('svg', { viewBox: '0 0 ' + S + ' ' + S, width: S, height: S, 'aria-hidden': 'true' });
      g.appendChild(sv('circle', { cx: S / 2, cy: S / 2, r: R, 'stroke-width': W, fill: 'none' }, 'wv-ring__track'));
      const arc = sv('circle', { cx: S / 2, cy: S / 2, r: R, 'stroke-width': W, fill: 'none', 'stroke-dasharray': L + ' ' + L, 'stroke-dashoffset': L, transform: 'rotate(-90 ' + S / 2 + ' ' + S / 2 + ')' }, 'wv-ring__arc');
      g.appendChild(arc); fig.appendChild(g);
      fillTone(fig);
      // The value in the ring's middle; the small ring (24) has no room inside, so its value sits beside it, mono.
      const mid = c.showValue === false ? null : text('span', size === 'sm' ? 'wv-ring__side' : 'wv-ring__v');
      if (mid && size !== 'sm') fig.appendChild(mid);
      if (mid && size === 'sm') { const line = h('div', 'wv-ring__row'); line.appendChild(fig); line.appendChild(mid); el.appendChild(line); } else el.appendChild(fig);
      scope.bind((ctx) => progressValue(c, ctx), (p) => { arc.setAttribute('stroke-dashoffset', String(L * (1 - p.pct / 100))); setAttr(fig, 'aria-valuenow', Math.round(p.pct)); setAttr(fig, 'aria-label', p.shown); if (mid) setText(mid, p.shown); });
      return el;
    }
    // gauge: a 180° arc, stroke 6, the value under it, an optional target tick.
    const Wd = size === 'sm' ? 64 : size === 'lg' ? 160 : 112, SW = 6, R = (Wd - SW) / 2, Hh = R + SW;
    const fig = h('div', 'wv-gauge', { role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100' });
    const g = sv('svg', { viewBox: '0 0 ' + Wd + ' ' + Hh, width: Wd, height: Hh, 'aria-hidden': 'true' });
    const cx = Wd / 2, cy = R + SW / 2;
    const arcPath = (p) => { const a = Math.PI * (1 - p); return 'M ' + (cx - R) + ' ' + cy + ' A ' + R + ' ' + R + ' 0 0 1 ' + (cx + R * Math.cos(a)).toFixed(2) + ' ' + (cy - R * Math.sin(a)).toFixed(2); };
    g.appendChild(sv('path', { d: arcPath(1), 'stroke-width': SW, fill: 'none', 'stroke-linecap': 'round' }, 'wv-ring__track'));
    const arc = sv('path', { d: arcPath(0.0001), 'stroke-width': SW, fill: 'none', 'stroke-linecap': 'round' }, 'wv-ring__arc');
    g.appendChild(arc);
    const tick = sv('line', { 'stroke-width': 2 }, 'wv-gauge__target'); g.appendChild(tick);
    fig.appendChild(g); fillTone(fig);
    // The value centred under the arc, the label under it (the owner's drawing).
    const gbox = h('div', 'wv-gauge__box');
    gbox.appendChild(fig);
    if (value) gbox.appendChild(value);
    if (label) gbox.appendChild(label);
    el.appendChild(gbox);
    scope.bind((ctx) => ({ p: progressValue(c, ctx), t: c.target === undefined ? null : progressValue({ value: c.target, max: c.max }, ctx) }), ({ p, t }) => {
      arc.setAttribute('d', arcPath(Math.max(0.0001, p.pct / 100)));
      setAttr(fig, 'aria-valuenow', Math.round(p.pct)); if (value) setText(value, p.shown);
      setHidden(tick, !t || t.v === null);
      if (t && t.v !== null) { const a = Math.PI * (1 - t.pct / 100), r1 = R - 6, r2 = R + 6; tick.setAttribute('x1', (cx + r1 * Math.cos(a)).toFixed(2)); tick.setAttribute('y1', (cy - r1 * Math.sin(a)).toFixed(2)); tick.setAttribute('x2', (cx + r2 * Math.cos(a)).toFixed(2)); tick.setAttribute('y2', (cy - r2 * Math.sin(a)).toFixed(2)); }
    });
    return el;
  }
  function progressSteps(c, scope, el) {
    el.classList.add(c.direction === 'row' ? 'wv-steps--row' : 'wv-steps--col');
    el.setAttribute('role', 'list');
    if (c.label !== undefined) { const l = text('div', 'wv-prog__l'); el.appendChild(l); scope.bind((ctx) => evalText(c.label, ctx), (t) => setText(l, t)); }
    const list = h('div', 'wv-steps');
    el.appendChild(list);
    eachRows(scope, c, list, (rs) => {
      const r = h('div', 'wv-step', { role: 'listitem' });
      const mark = h('span', 'wv-step__mark');
      const t = text('span', 'wv-step__t');
      r.appendChild(mark); r.appendChild(t);
      rs.bind((ctx) => evalText(c.text !== undefined ? c.text : '{{row.text}}', ctx), (v) => setText(t, v));
      rs.bind((ctx) => {
        let s = c.status !== undefined ? resolveTone(c.status, ctx, 'todo') : (isObj(ctx.row) ? ctx.row.status : 'todo');
        if (!['done', 'current', 'failed', 'todo'].includes(s)) s = 'todo';
        return s;
      }, (s) => {
        for (const k of ['done', 'current', 'failed', 'todo']) setClass(r, 'is-' + k, k === s);
        empty(mark);
        if (STEP_MARK[s]) mark.appendChild(icon(STEP_MARK[s]));
        else if (s === 'current' && c.live) mark.appendChild(spinner());
        else mark.appendChild(h('span', 'wv-step__ring'));
        setAttr(r, 'aria-current', s === 'current' ? 'step' : null);
      });
      return r;
    }, null, { empty: false });
    return el;
  }

  // ─── Checklist, timeline ───────────────────────────────────────────────

  B.checklist = (c, scope) => {
    const M = scope.M;
    const el = h('div', 'wv-check', { role: 'list' });
    const keyField = typeof c.key === 'string' ? c.key : 'id';
    const can = !!(c.bind || c.action !== undefined);
    eachRows(scope, Object.assign({}, c, { key: keyField }), el, (rs) => {
      const r = h(can ? 'button' : 'div', 'wv-check__it' + (can ? ' wv-check__it--click' : ''), can ? { type: 'button', role: 'checkbox' } : { role: 'checkbox', 'aria-disabled': 'true' });
      const boxEl = h('span', 'wv-check__box'); boxEl.appendChild(icon('check'));
      const t = text('span', 'wv-check__t');
      r.appendChild(boxEl); r.appendChild(t);
      rs.bind((ctx) => evalText(c.text !== undefined ? c.text : '{{row.text}}', ctx), (v) => setText(t, v));
      const idOf = (ctx) => (isObj(ctx.row) && ctx.row[keyField] !== undefined ? ctx.row[keyField] : ctx.index);
      const isDone = (ctx) => {
        if (c.bind) { const list = readPath(c.bind, ctx); return Array.isArray(list) && list.some((x) => same(x, idOf(ctx))); }
        if (c.done !== undefined) return evalCond(c.done, ctx);
        return isObj(ctx.row) && truthy(ctx.row.done);
      };
      rs.bind(isDone, (d) => { setAttr(r, 'aria-checked', d ? 'true' : 'false'); setClass(r, 'is-done', d); });
      if (can) rs.listen(r, 'click', () => {
        if (c.bind) {
          const cur = readPath(c.bind, rs.ctx); const list = Array.isArray(cur) ? cur.slice() : [];
          const id = idOf(rs.ctx); const i = list.findIndex((x) => same(x, id));
          if (i >= 0) list.splice(i, 1); else list.push(id);
          setKey(M, c.bind, list).then((x) => showFailure(r, x));
        }
        if (c.action !== undefined) runActions(M, rs, c.action, { press: true, el: r }).then((x) => showFailure(r, x));
      });
      return r;
    }, null, {});
    return el;
  };

  B.timeline = (c, scope) => {
    const el = h('div', 'wv-tl', { role: 'list' });
    const order = (ctx) => {
      let list = Array.isArray(c.items) ? c.items : readPath(c.items, ctx);
      list = Array.isArray(list) ? list.slice() : [];
      const t = (r, i) => { const x = evalValue(c.time, makeCtxLike(ctx, r, i)); return toTime(x, { utc: ctx.utc }); };
      const keyed = list.map((r, i) => [r, t(r, i), i]);
      if (keyed.every((k) => k[1] !== null)) keyed.sort((a, b) => (c.order === 'oldest-first' ? a[1] - b[1] : b[1] - a[1]) || a[2] - b[2]);
      return keyed.map((k) => k[0]);
    };
    eachRows(scope, c, el, (rs) => {
      const r = h('div', 'wv-tl__it', { role: 'listitem' });
      const dot = h('span', 'wv-tl__dot'); bindTone(rs, dot, 'wv-dot', c.tone);
      const words = h('div', 'wv-tl__words');
      if (c.time !== undefined) { const tm = text('div', 'wv-tl__time'); words.appendChild(tm); rs.bind((ctx) => fmt(evalValue(c.time, ctx), c.timeFormat || 'ago', ctx), (v) => setText(tm, v)); }
      const t = text('div', 'wv-tl__t'); words.appendChild(t);
      rs.bind((ctx) => evalText(c.title, ctx), (v) => setText(t, v));
      if (c.sub !== undefined) { const s = text('div', 'wv-tl__sub'); words.appendChild(s); rs.bind((ctx) => evalText(c.sub, ctx), (v) => { setText(s, v); setHidden(s, !v); }); }
      r.appendChild(dot); r.appendChild(words);
      return r;
    }, null, { list: order });
    return el;
  };
  /** A context for one row, read outside its scope (sorting by a row's time). */
  function makeCtxLike(ctx, row, index) {
    return { data: ctx.data, store: ctx.store, storeDefaults: ctx.storeDefaults, state: ctx.state, now: ctx.now, utc: ctx.utc, row, index };
  }

  // ─── Calendar (our own month grid, D8) ─────────────────────────────────

  const DAY = 86400000;
  const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
  const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  /** A day as "YYYY-MM-DD" in the shown zone, from anything toTime reads; null when it reads nothing. */
  function dayKey(v, utc) {
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
    const t = toTime(v, { utc });
    if (t === null) return null;
    const f = fields(t, utc);
    return f.y + '-' + pad2(f.mo + 1) + '-' + pad2(f.d);
  }
  /** The month a value names: { y, mo }. */
  function monthOf(v, utc, now) {
    if (typeof v === 'string' && /^\d{4}-\d{2}$/.test(v)) return { y: Number(v.slice(0, 4)), mo: Number(v.slice(5, 7)) - 1 };
    const k = dayKey(v, utc) || dayKey(now, utc);
    return { y: Number(k.slice(0, 4)), mo: Number(k.slice(5, 7)) - 1 };
  }
  function calendarGrid(scope, { month, marks, selected, min, max, onPick, compact }) {
    const M = scope.M;
    const el = h('div', 'wv-cal' + (compact ? ' wv-cal--compact' : '') + (onPick ? '' : ' wv-cal--read'));
    const head = h('div', 'wv-cal__head');
    const title = text('span', 'wv-cal__t');
    const prev = iconButton('chevron-left', 'Previous month'), next = iconButton('chevron-right', 'Next month');
    head.appendChild(title); head.appendChild(prev); head.appendChild(next);
    el.appendChild(head);
    const grid = h('div', 'wv-cal__grid', { role: 'grid' });
    for (const w of WEEKDAYS) grid.appendChild(text('span', 'wv-cal__wd', w));
    const cells = [];
    for (let i = 0; i < 42; i++) {
      const b = h('button', 'wv-cal__day', { type: 'button', role: 'gridcell' });
      const n = text('span', 'wv-cal__n'); const d = h('span', 'wv-cal__dot');
      b.appendChild(n); b.appendChild(d);
      grid.appendChild(b); cells.push({ b, n, d, key: '' });
      scope.listen(b, 'click', () => { if (!cells[i].key || !onPick) return; const k = at = cells[i].key; onPick(k, grid); toDay(k, grid.contains(document.activeElement)); });
    }
    el.appendChild(grid);
    // shift: months from the bound one, begun again when that changes (a day chosen in another month is that month now).
    // at: the day the keys stand on, the grid's one Tab stop.
    let shift = 0, from = '', at = null;
    const limits = () => [min ? dayKey(min(scope.ctx), M.utc) : null, max ? dayKey(max(scope.ctx), M.utc) : null];
    const draw = () => {
      const ctx = scope.ctx;
      const base = monthOf(month(ctx), M.utc, ctx.now);
      if (from !== base.y + '-' + base.mo) { from = base.y + '-' + base.mo; shift = 0; }
      const m0 = new Date(Date.UTC(base.y, base.mo + shift, 1));
      const y = m0.getUTCFullYear(), mo = m0.getUTCMonth();
      setText(title, MONTH_NAMES[mo] + ' ' + y);
      const lead = (m0.getUTCDay() + 6) % 7;
      const start = Date.UTC(y, mo, 1) - lead * DAY;
      const today = dayKey(ctx.now, M.utc);
      const sel = selected ? dayKey(selected(ctx), M.utc) : null;
      const mk = marks ? marks(ctx) : {};
      const [lo, hi] = limits();
      const keyAt = (i) => { const d = new Date(start + i * DAY); return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()); };
      const shown = cells.map((x, i) => keyAt(i)), free = shown.filter((k) => !(lo && k < lo) && !(hi && k > hi));
      const month1 = y + '-' + pad2(mo + 1), inMonth = (k) => !!k && k.slice(0, 7) === month1 && free.includes(k);
      const stop = [at, sel, today].find(inMonth) || free.find(inMonth) || free[0];
      cells.forEach((cl, i) => {
        const dd = new Date(start + i * DAY);
        const key = cl.key = shown[i];
        setText(cl.n, String(dd.getUTCDate()));
        setClass(cl.b, 'is-out', dd.getUTCMonth() !== mo);
        setClass(cl.b, 'is-today', key === today);
        setAttr(cl.b, 'aria-selected', key === sel ? 'true' : 'false');
        setAttr(cl.b, 'aria-label', dd.getUTCDate() + ' ' + MONTH_NAMES[dd.getUTCMonth()] + ' ' + dd.getUTCFullYear());
        const off = (lo && key < lo) || (hi && key > hi) || !onPick;
        cl.b.disabled = !!off && !!onPick;
        setAttr(cl.b, 'tabindex', onPick && key === stop ? '0' : '-1');
        const t = mk[key];
        setHidden(cl.d, !t);
        for (const tn of ['default', 'ok', 'warn', 'bad']) setClass(cl.d, 'wv-dot--' + tn, t === tn);
      });
    };
    // To a day by the keys, in reach, with its month shown: the date picker's own keys (CrundiDS.when).
    const toDay = (k, focus) => {
      const [lo, hi] = limits();
      at = lo && k < lo ? lo : hi && k > hi ? hi : k;
      const base = monthOf(month(scope.ctx), M.utc, scope.ctx.now);
      shift = (Number(at.slice(0, 4)) - base.y) * 12 + Number(at.slice(5, 7)) - 1 - base.mo;
      draw();
      const c = cells.find((x) => x.key === at);
      if (c && focus) c.b.focus();
    };
    if (onPick) scope.listen(grid, 'keydown', (e) => {
      const here = cells.find((x) => x.b === e.target);
      if (!here || e.altKey || e.ctrlKey || e.metaKey) return;
      const day = (n) => new Date(Date.parse(here.key) + n * DAY).toISOString().slice(0, 10);
      const mon = (n) => {
        const [y, m, d] = here.key.split('-').map(Number), last = new Date(Date.UTC(y, m + n, 0)).getUTCDate();
        return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10);
      };
      const wd = (new Date(here.key).getUTCDay() + 6) % 7;
      const to = { ArrowLeft: () => day(-1), ArrowRight: () => day(1), ArrowUp: () => day(-7), ArrowDown: () => day(7), PageUp: () => mon(-1), PageDown: () => mon(1), Home: () => day(-wd), End: () => day(6 - wd) }[e.key];
      if (!to) return;
      e.preventDefault();
      toDay(to(), true);
    });
    scope.listen(prev, 'click', () => { shift--; draw(); });
    scope.listen(next, 'click', () => { shift++; draw(); });
    scope.bind((ctx) => ({ m: month(ctx), s: selected ? selected(ctx) : null, k: marks ? marks(ctx) : null, lo: min ? min(ctx) : null, hi: max ? max(ctx) : null }), draw);
    return el;
  }
  function marksOf(c) {
    if (!isObj(c.marks)) return null;
    return (ctx) => {
      const out = {};
      const list = readPath(c.marks.path, ctx);
      toList(list).forEach((r, i) => {
        const rc2 = makeCtxLike(ctx, r, i);
        const k = dayKey(evalValue(c.marks.date, rc2), ctx.utc);
        if (k) out[k] = tone(resolveTone(c.marks.tone, rc2, 'default'));
      });
      return out;
    };
  }
  B.calendar = (c, scope) => {
    const M = scope.M;
    const bindKey = isObj(c.select) && typeof c.select.bind === 'string' ? c.select.bind : null;
    return calendarGrid(scope, {
      month: (ctx) => (c.month !== undefined ? evalValue(c.month, ctx) : bindKey ? readPath(bindKey, ctx) || ctx.now : ctx.now),
      marks: marksOf(c),
      selected: bindKey ? (ctx) => readPath(bindKey, ctx) : null,
      min: c.min !== undefined ? (ctx) => evalValue(c.min, ctx) : null,
      max: c.max !== undefined ? (ctx) => evalValue(c.max, ctx) : null,
      onPick: bindKey ? (k, el) => keep(M, bindKey, k, el) : null,
      compact: scope.M.el && scope.M.el.classList.contains('wv-compact'),
    });
  };

  // ─── Heatmap ───────────────────────────────────────────────────────────

  B.heatmap = (c, scope) => {
    const el = h('div', 'wv-heat');
    const body = h('div', 'wv-heat__body');
    el.appendChild(body);
    const key = h('div', 'wv-heat__key');
    key.appendChild(text('span', 'wv-heat__lab', 'Less'));
    for (let i = 0; i < 5; i++) key.appendChild(h('span', 'wv-heat__cell wv-heat--' + i));
    key.appendChild(text('span', 'wv-heat__lab', 'More'));
    el.appendChild(key);
    scope.bind((ctx) => {
      const list = toList(Array.isArray(c.items) ? c.items : readPath(c.items, ctx)).filter(isObj);
      return list.map((r) => [r[c.x || 'date'], r[c.y || 'y'], num(r[c.value])]);
    }, (rows) => {
      empty(body);
      const max = rows.reduce((m, r) => Math.max(m, r[2] || 0), 0);
      const level = (v) => (!v || v <= 0 || !max ? 0 : clamp(Math.ceil(v / max * 4), 1, 4));
      const ctx = scope.ctx;
      const cell = (v, label) => { const s = h('span', 'wv-heat__cell wv-heat--' + level(v), { title: label, 'aria-label': label }); return s; };
      if (c.columns === 'category') {
        const xs = [], ys = [], at = new Map();
        for (const [x, y, v] of rows) { const xk = toText(x, ''), yk = toText(y, ''); if (!xs.includes(xk)) xs.push(xk); if (!ys.includes(yk)) ys.push(yk); at.set(xk + '\u0000' + yk, (at.get(xk + '\u0000' + yk) || 0) + (v || 0)); }
        const g = h('div', 'wv-heat__grid'); g.style.setProperty('--wv-heat-cols', String(xs.length));
        g.appendChild(h('span'));
        // Each column's label on its own cell, its first two characters (9 mono), the whole in its title, as Android.
        for (const x of xs) { const l = text('span', 'wv-heat__xl wv-heat__xl--cat', [...x].slice(0, 2).join('')); if ([...x].length > 2) l.setAttribute('title', x); g.appendChild(l); }
        for (const y of ys) {
          g.appendChild(text('span', 'wv-heat__yl', y));
          for (const x of xs) { const v = at.get(x + '\u0000' + y) || 0; g.appendChild(cell(v, x + ', ' + y + ': ' + fmt(v, c.format, ctx))); }
        }
        body.appendChild(g);
        return;
      }
      // By week: a column a week (Monday first), a row a weekday; month names over the first week of each month.
      const days = new Map();
      for (const [x, , v] of rows) { const k = dayKey(x, ctx.utc); if (k) days.set(k, (days.get(k) || 0) + (v || 0)); }
      const keys = [...days.keys()].sort();
      if (!keys.length) { body.appendChild(text('div', 'wv-none', 'Nothing to show')); return; }
      const t0 = Date.UTC(+keys[0].slice(0, 4), +keys[0].slice(5, 7) - 1, +keys[0].slice(8, 10));
      const t1 = Date.UTC(+keys[keys.length - 1].slice(0, 4), +keys[keys.length - 1].slice(5, 7) - 1, +keys[keys.length - 1].slice(8, 10));
      const start = t0 - ((new Date(t0).getUTCDay() + 6) % 7) * DAY;
      const weeks = Math.min(60, Math.floor((t1 - start) / DAY / 7) + 1);
      const g = h('div', 'wv-heat__grid wv-heat__grid--week'); g.style.setProperty('--wv-heat-cols', String(weeks));
      g.appendChild(h('span'));
      let lastMonth = -1;
      for (let w = 0; w < weeks; w++) {
        const d = new Date(start + w * 7 * DAY);
        const m = d.getUTCMonth();
        g.appendChild(text('span', 'wv-heat__xl', m !== lastMonth ? MONTHS[m] : ''));
        lastMonth = m;
      }
      for (let wd = 0; wd < 7; wd++) {
        g.appendChild(text('span', 'wv-heat__yl', wd % 2 === 0 ? ['Mon', '', 'Wed', '', 'Fri', '', 'Sun'][wd] : ''));
        for (let w = 0; w < weeks; w++) {
          const d = new Date(start + (w * 7 + wd) * DAY);
          const k = d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
          const t = start + (w * 7 + wd) * DAY;
          if (t < t0 || t > t1) { g.appendChild(h('span', 'wv-heat__cell wv-heat--none')); continue; }
          const v = days.get(k) || 0;
          g.appendChild(cell(v, d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()] + ': ' + fmt(v, c.format, ctx)));
        }
      }
      body.appendChild(g);
    });
    return el;
  };

  // ─── Countdown: once a second while it runs and is on screen, then it stops ───

  B.countdown = (c, scope) => {
    const M = scope.M;
    const el = h('div', 'wv-count wv-count--' + (['sm', 'md', 'lg'].includes(c.size) ? c.size : 'md'));
    if (c.label !== undefined) { const l = text('div', 'wv-count__l'); el.appendChild(l); scope.bind((ctx) => evalText(c.label, ctx), (t) => setText(l, t)); }
    const fig = text('div', 'wv-count__v', ''); fig.setAttribute('role', 'timer');
    el.appendChild(fig);
    let to = null, timer = 0, seen = false, running = false;
    const clock = () => (M.fixedNow !== null ? M.fixedNow : Date.now());
    const draw = () => {
      clearTimeout(timer); timer = 0;
      if (to === null) { setText(fig, '–'); running = false; return; }
      const r = to - clock();
      if (r <= 0) {
        running = false;
        const ended = c.endText !== undefined ? evalText(c.endText, scope.ctx) : 'Ended ' + format(to, 'ago', { now: clock(), utc: M.utc });
        setText(fig, ended); setClass(el, 'is-ended', true);
        return;
      }
      setClass(el, 'is-ended', false);
      setText(fig, r >= 3600000 ? format(r, 'duration') : format(r, 'clock'));
      running = true;
      if (M.fixedNow === null && seen && document.visibilityState !== 'hidden') timer = setTimeout(draw, r >= 3600000 ? (r % 60000) + 20 : (r % 1000) + 20);
    };
    scope.bind((ctx) => toTime(evalValue(c.to, ctx), { utc: ctx.utc }), (t) => { to = t; draw(); });
    if (typeof IntersectionObserver === 'function') {
      const io = new IntersectionObserver((es) => { const on = es.some((e) => e.isIntersecting); if (on !== seen) { seen = on; if (on) draw(); else { clearTimeout(timer); timer = 0; } } });
      io.observe(el);
      scope.on(() => io.disconnect());
    } else seen = true;
    const vis = () => { if (document.visibilityState === 'hidden') { clearTimeout(timer); timer = 0; } else if (running || seen) draw(); };
    scope.listen(document, 'visibilitychange', vis);
    scope.on(() => clearTimeout(timer));
    return el;
  };

  // ─── Log and code ──────────────────────────────────────────────────────

  function lineLevel(c, line, raw) {
    const L = c.level;
    if (isObj(L) && typeof L.field === 'string' && isObj(raw)) {
      const v = String(raw[L.field] || '').toLowerCase();
      if (/^(error|err|bad|fatal|failed|fail)$/.test(v)) return 'bad';
      if (/^(warn|warning)$/.test(v)) return 'warn';
      if (/^(ok|success|passed|done)$/.test(v)) return 'ok';
      return '';
    }
    if (isObj(L) && isObj(L.patterns)) {
      for (const k of ['bad', 'warn', 'ok']) {
        const p = L.patterns[k];
        if (typeof p === 'string') { try { if (new RegExp(p).test(line)) return k; } catch (e) { /* the lint checks it */ } }
      }
    }
    return '';
  }
  B.log = (c, scope) => {
    const el = h('div', 'wv-log' + (c.wrap ? ' wv-log--wrap' : ''));
    const pre = h('div', 'wv-log__lines', { role: 'log' });
    el.appendChild(pre);
    const none = text('div', 'wv-log__none', 'No lines yet'); none.hidden = true; el.appendChild(none);
    const all = h('button', 'ds-btn ds-btn--sm ds-btn--ghost wv-log__all', { type: 'button', hidden: true });
    el.appendChild(all);
    let open = false;
    const show = clamp(Math.round(num(c.show) || 12), 1, 40), max = clamp(Math.round(num(c.max) || 500), 1, 500);
    const read = (ctx) => {
      let v = typeof c.lines === 'string' && c.lines.includes('{{') ? renderTemplate(c.lines, ctx) : typeof c.lines === 'string' ? readPath(c.lines, ctx) : c.lines;
      if (v === undefined && typeof c.lines === 'string' && !parsePath(c.lines)) v = c.lines;
      if (typeof v === 'string') v = v.replace(/\r\n/g, '\n').split('\n');
      return toList(v).slice(-max).map((r) => (isObj(r) ? [toText(r.text !== undefined ? r.text : r.line !== undefined ? r.line : r.message, ''), r] : [toText(r, ''), null]));
    };
    const draw = () => {
      const lines = read(scope.ctx);
      const shown = open ? lines : lines.slice(-show);
      while (pre.childNodes.length > shown.length) pre.removeChild(pre.lastChild);
      shown.forEach(([t, raw], i) => {
        let d = pre.childNodes[i];
        if (!d) { d = h('div', 'wv-log__l'); pre.appendChild(d); }
        setText(d, t);
        const lv = lineLevel(c, t, raw);
        for (const k of ['bad', 'warn', 'ok']) setClass(d, 'wv-log--' + k, lv === k);
      });
      setHidden(all, open || lines.length <= show); setText(all, 'Show all ' + lines.length);
      setHidden(none, lines.length > 0); setHidden(pre, !lines.length);
    };
    scope.bind((ctx) => read(ctx), draw);
    scope.listen(all, 'click', () => { open = true; draw(); });
    return el;
  };
  B.code = (c, scope) => {
    const el = h('div', 'wv-log wv-code' + (c.wrap ? ' wv-log--wrap' : ''));
    const bar = h('div', 'wv-code__bar');
    if (typeof c.language === 'string' && c.language) bar.appendChild(text('span', 'wv-code__lang', c.language));
    const copy = iconButton('copy', 'Copy');
    bar.appendChild(copy); el.appendChild(bar);
    const pre = h('pre', 'wv-code__t');
    el.appendChild(pre);
    scope.bind((ctx) => evalText(c.text, ctx), (t) => setText(pre, t));
    scope.listen(copy, 'click', () => copyText(pre.textContent).then((ok) => { if (ok) scope.M.toast('Copied'); }));
    return el;
  };

  // ─── Image and audio ───────────────────────────────────────────────────

  B.image = (c, scope) => {
    const M = scope.M;
    const fig = h('div', 'wv-img wv-img--' + (c.fit === 'cover' ? 'cover' : 'contain'));
    if (typeof c.height === 'number') fig.style.height = clamp(c.height, 24, 960) + 'px';
    else if (typeof c.ratio === 'string' && /^\d+(\.\d+)?:\d+(\.\d+)?$/.test(c.ratio)) fig.style.aspectRatio = c.ratio.replace(':', ' / ');
    const img = h('img', 'wv-img__i', { decoding: 'async', loading: 'lazy' });
    fig.appendChild(img);
    // Nothing to show: the image icon and the alt text, as on Android.
    const none = h('span', 'wv-img__none'); none.hidden = true; fig.appendChild(none);
    none.appendChild(icon('image', 'wv-img__ic'));
    const noneT = text('span', 'wv-img__alt'); none.appendChild(noneT);
    scope.bind((ctx) => evalText(c.alt, ctx), (t) => { setAttr(img, 'alt', t); setText(noneT, t); });
    let cur = '', again = false;
    scope.bind((ctx) => resolveSrc(c.src, ctx), (ref) => {
      // An image is never a remote address: the widget's own folder, its uploads or its project.
      cur = ref && !/^https?:/i.test(ref) ? ref : ''; again = false;
      const url = cur ? fileUrl(M, cur) : '';
      setHidden(img, !url); setHidden(none, !!url);
      if (url) setAttr(img, 'src', url); else img.removeAttribute('src');
    });
    // The address carries a short-lived sign-in: an image first shown after it ran out asks once more with a fresh one.
    // When the address has not changed (a tab that slept), the host renews the sign-in first (o.refreshAuth).
    const gaveUp = () => { setHidden(img, true); setHidden(none, false); };
    scope.listen(img, 'error', () => {
      if (again || !cur) { gaveUp(); return; }
      again = true;
      const was = img.getAttribute('src'), ref = cur;
      const u = fileUrl(M, cur);
      if (u && u !== was) { img.setAttribute('src', u); return; }
      if (typeof M.o.refreshAuth !== 'function') { gaveUp(); return; }
      Promise.resolve().then(() => M.o.refreshAuth()).then((ok) => {
        if (M.dead || cur !== ref) return;
        const u2 = ok ? fileUrl(M, cur) : '';
        if (u2) img.setAttribute('src', u2); else gaveUp();
      }, () => { if (!M.dead && cur === ref) gaveUp(); });
    });
    return fig;
  };
  const mmss = (s) => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + pad2(s % 60); };
  B.audio = (c, scope) => {
    const M = scope.M;
    // The player's row, and under it the failure line when its file cannot play ("Could not play <title>:
    // <reason>" with Retry), as Android's NAudioPlayer has it.
    const box = h('div', 'wv-audio-box');
    const el = h('div', 'wv-audio');
    box.appendChild(el);
    const play = iconButton('play', 'Play', { row: false });
    el.appendChild(play);
    let title = '';
    if (c.title !== undefined) { const t = text('span', 'wv-audio__t'); el.appendChild(t); scope.bind((ctx) => evalText(c.title, ctx), (v) => { title = v == null ? '' : String(v); setText(t, v); }); }
    const bar = h('input', 'wv-range wv-audio__bar', { type: 'range', min: '0', max: '1000', step: '1', value: '0', 'aria-label': 'Position' });
    const time = text('span', 'wv-audio__time', '0:00');
    el.appendChild(bar); el.appendChild(time);
    const fail = h('div', 'wv-audio__fail', { hidden: true }); box.appendChild(fail);
    let src = '', a = null;
    const paint = () => {
      const d = a && Number.isFinite(a.duration) ? a.duration : 0, t = a ? a.currentTime : 0;
      const v = d ? Math.round(t / d * 1000) : 0;
      if (String(v) !== bar.value) bar.value = String(v);
      bar.style.setProperty('--wv-pct', (v / 10) + '%');
      setText(time, mmss(t) + (d ? ' / ' + mmss(d) : ''));
    };
    const setPlaying = (on) => { empty(play); play.appendChild(icon(on ? 'pause' : 'play')); setAttr(play, 'title', on ? 'Pause' : 'Play'); setAttr(play, 'aria-label', on ? 'Pause' : 'Play'); };
    const clearFail = () => { if (!fail.hidden) { setHidden(fail, true); empty(fail); } };
    const drop = () => { if (a) { const x = a; a = null; x.pause(); x.removeAttribute('src'); } };
    let start = null;
    const failed = (reason) => {
      drop(); setPlaying(false); paint();
      empty(fail);
      fail.appendChild(alertLine('bad', 'Could not play ' + (title || 'the sound') + ': ' + (reason || 'it could not be fetched'), 'Retry', () => start()));
      setHidden(fail, false);
    };
    scope.bind((ctx) => resolveSrc(c.src, ctx), (ref) => { src = fileUrl(M, ref); drop(); setPlaying(false); paint(); clearFail(); play.disabled = !src; });
    start = () => {
      if (!src) return;
      clearFail();
      if (!a) {
        const x = a = new Audio(src); x.loop = !!c.loop; x.preload = 'auto';
        x.addEventListener('timeupdate', paint); x.addEventListener('loadedmetadata', paint);
        x.addEventListener('pause', () => setPlaying(false)); x.addEventListener('play', () => setPlaying(true));
        x.addEventListener('ended', () => { setPlaying(false); paint(); });
        // The file cannot be fetched or decoded: the reason is the one Android gives.
        x.addEventListener('error', () => { if (a === x) failed('it could not be fetched'); });
      }
      const mine = a;
      playing(M, { stop: () => mine.pause() });
      mine.play().catch((e) => {
        if (a !== mine) return;
        // A pause before it began (AbortError) or the browser wanting a press first (NotAllowedError) is no failure.
        if (e && (e.name === 'AbortError' || e.name === 'NotAllowedError')) setPlaying(false);
        else failed('it could not be fetched');
      });
    };
    scope.listen(play, 'click', () => {
      if (!src) return;
      if (!a || a.paused) start();
      else a.pause();
    });
    scope.listen(bar, 'input', () => { if (a && Number.isFinite(a.duration)) { a.currentTime = Number(bar.value) / 1000 * a.duration; paint(); } else bar.style.setProperty('--wv-pct', (Number(bar.value) / 10) + '%'); });
    scope.on(() => drop());
    if (typeof c.id === 'string') M.previews[c.id] = (st) => { if (st === 'failed') failed('it could not be fetched'); };
    return box;
  };

  // ─── Charts (SVG built here; no library) ───────────────────────────────
  // A chart reads its own width to draw at it (a ResizeObserver: once when shown, then only when its width
  // changes) and redraws when the values it reads change (compared by their text). Colours are classes that set
  // `color` (wv-c-series-1 … wv-c-other), the marks use currentColor, so the tokens stay in the CSS.

  const DASHES = ['', '2 3', '8 4', '8 3 2 3'];
  const MARKERS = ['circle', 'square', 'triangle', 'diamond'];
  const CH = 6.6; // the width of one character of the 11 px mono axis labels, so labels are placed without measuring
  // One chart look on every client (design system, "One chart look"), held equal by fixtures/native-widgets/chart-ticks.json.
  const NICE = [1, 2, 2.5, 5];
  /** The axis over [lo, hi] in 3 to 5 nice steps (1, 2, 2.5 or 5 × 10ⁿ): the smallest such step that covers the range
   *  in at most 5. zero: the axis starts at 0 (bars and areas). -> { lo, hi, step, ticks } */
  function niceTicks(lo, hi, zero) {
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) { lo = 0; hi = zero ? 1 : 0; }
    if (lo > hi) { const t = lo; lo = hi; hi = t; }
    if (zero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
    // Values nearer than the 12 digits a tick is written with (0.3 beside 0.1 + 0.2) are one value: no step between
    // them can be written, and a count of such steps passes 2^53, where k + 1 is k.
    if (hi - lo <= Math.max(Math.abs(lo), Math.abs(hi)) * 1e-12) hi = lo;
    if (lo === hi) { if (lo === 0) hi = 1; else { const d = Math.abs(lo) * 0.1; lo -= d; hi += d; if (zero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); } } }
    const tidy = (x) => { const r = Number(x.toPrecision(12)); return r === 0 ? 0 : r; };
    for (let e = Math.max(-324, Math.floor(Math.log10((hi - lo) / 5))); e < 400; e++) {
      for (const m of NICE) {
        const step = tidy(m * Math.pow(10, e));
        if (!step) continue; // under the smallest number there is
        const a = Math.floor(lo / step + 1e-9), b = Math.ceil(hi / step - 1e-9);
        if (b - a > 5) continue;
        const ticks = [];
        for (let k = a; k <= b; k++) ticks.push(tidy(k * step));
        if (!Number.isFinite(a * step) || !Number.isFinite(b * step)) break; // past the largest
        return { lo: tidy(a * step), hi: tidy(b * step), step, ticks };
      }
    }
    return { lo, hi, step: hi - lo, ticks: [lo, hi] };
  }
  /** Which of n points (0 … n-1) carry an x label when `fit` labels fit: on data points, the first and the last always,
   *  the rest at an even step through the points so 3 to 5 show (a category axis shows every one that fits). */
  function xLabelIndexes(n, fit, category) {
    if (n <= 0) return [];
    if (n === 1) return [0];
    const cap = Math.max(2, Math.min(category ? n : 5, n, Math.floor(fit) || 2));
    if (cap >= n) return Array.from({ length: n }, (_, i) => i);
    if (cap < 3) return [0, n - 1];
    for (let k = cap; k >= 3; k--) if ((n - 1) % (k - 1) === 0) return Array.from({ length: k }, (_, j) => j * (n - 1) / (k - 1));
    const st = Math.ceil((n - 1) / (cap - 1));
    const out = [];
    for (let i = 0; i < n - 1; i += st) out.push(i);
    if (out.length > 1 && n - 1 - out[out.length - 1] <= st / 2) out.pop();
    out.push(n - 1);
    return out;
  }
  function colourOf(s, i) {
    if (s && typeof s.tone === 'string' && (SERIES.includes(s.tone) || ['ok', 'warn', 'bad', 't2'].includes(s.tone))) return s.tone;
    return i < 8 ? SERIES[i] : 'other';
  }
  /** What a chart shows, from the data: { kind, series: [{ name, colour, ys: [number|null], pts: [[x, y]] }], xs, xType, slices }. */
  function chartModel(c, ctx) {
    const rows = toList(Array.isArray(c.items) ? c.items : typeof c.items === 'string' ? readPath(c.items, ctx) : undefined);
    const out = { kind: c.kind, xType: c.xType || 'category', series: [], xs: [], slices: null };
    if (c.kind === 'pie') {
      let sl = [];
      if (c.slices !== undefined) {
        const src = Array.isArray(c.slices) ? c.slices : toList(readPath(c.slices, ctx));
        sl = src.filter(isObj).map((s, i) => { const rc2 = makeCtxLike(ctx, s, i); return { label: evalText(s.label !== undefined ? s.label : '{{row.label}}', rc2), value: num(evalValue(s.value !== undefined ? s.value : 'row.value', rc2)) || 0, colour: colourOf(s, i) }; });
      } else {
        const sr = toList(c.series)[0] || {};
        sl = rows.filter(isObj).map((r, i) => ({ label: toText(r[c.x], ''), value: num(r[sr.y]) || 0, colour: colourOf(null, i) }));
      }
      if (sl.length > 8) { const rest = sl.slice(7).reduce((n, s) => n + s.value, 0); sl = sl.slice(0, 7).concat([{ label: 'Other', value: rest, colour: 'other' }]); }
      out.slices = sl;
      return out;
    }
    const xs = c.x ? rows.map((r) => (isObj(r) ? r[c.x] : undefined)) : [];
    let series = toList(c.series).filter(isObj).map((s, i) => {
      let ys = [], pts = null;
      if (s.values !== undefined) {
        const v = toList(typeof s.values === 'string' ? readPath(s.values, ctx) : s.values);
        if (v.length && (Array.isArray(v[0]) || isObj(v[0]))) pts = v.map((p) => (Array.isArray(p) ? [p[0], num(p[1])] : [p.x, num(p.y)]));
        else ys = v.map(num);
      } else ys = rows.map((r) => (isObj(r) ? num(r[s.y]) : null));
      return { name: s.name !== undefined ? evalText(s.name, ctx) : s.y || 'Series ' + (i + 1), colour: colourOf(s, i), ys, pts };
    });
    if (series.length > 8) {
      const rest = series.slice(8);
      const n = Math.max(...rest.map((s) => s.ys.length));
      const ys = Array.from({ length: n }, (_, j) => rest.reduce((a, s) => (s.ys[j] === null || s.ys[j] === undefined ? a : (a || 0) + s.ys[j]), null));
      series = series.slice(0, 8).concat([{ name: 'Other', colour: 'other', ys, pts: null }]);
    }
    out.series = series;
    // Values with no x: the points are in order, with no labels under them (an index means nothing to read).
    out.noX = !xs.length && !series.some((x) => x.pts);
    out.xs = xs.length ? xs : Array.from({ length: Math.max(0, ...series.map((s) => (s.pts ? s.pts.length : s.ys.length))) }, (_, i) => i);
    return out;
  }
  function legendOf(model, el, where, pie, ctx, c) {
    empty(el);
    const items = pie ? model.slices : model.series;
    const total = pie ? model.slices.reduce((n, s) => n + s.value, 0) : 0;
    setHidden(el, where === 'none' || items.length < 2);
    for (const it of items) {
      const r = h('span', 'wv-legend__it');
      r.appendChild(h('span', 'wv-legend__sw wv-c-' + it.colour));
      r.appendChild(text('span', 'wv-legend__t', pie ? it.label : it.name));
      // A slice's value, then its share; when the values are shares already (format pct), the share alone.
      if (pie && c.format !== 'pct') r.appendChild(text('span', 'wv-legend__v', fmt(it.value, c.format, ctx)));
      if (pie) r.appendChild(text('span', 'wv-legend__v', total ? format(it.value / total * 100, 'pct') : '–'));
      el.appendChild(r);
    }
  }
  /** A rounded bar: radius r at the value's end, square at the baseline. */
  function barPath(x, y0, w, y1, r) {
    const top = Math.min(y0, y1), bot = Math.max(y0, y1), hgt = bot - top;
    r = Math.max(0, Math.min(r, w / 2, hgt));
    if (y1 <= y0) return 'M' + x + ',' + bot + 'V' + (top + r) + 'Q' + x + ',' + top + ' ' + (x + r) + ',' + top + 'H' + (x + w - r) + 'Q' + (x + w) + ',' + top + ' ' + (x + w) + ',' + (top + r) + 'V' + bot + 'Z';
    return 'M' + x + ',' + top + 'V' + (bot - r) + 'Q' + x + ',' + bot + ' ' + (x + r) + ',' + bot + 'H' + (x + w - r) + 'Q' + (x + w) + ',' + bot + ' ' + (x + w) + ',' + (bot - r) + 'V' + top + 'Z';
  }
  function marker(shape, x, y, r, cls) {
    if (shape === 'square') return sv('rect', { x: x - r, y: y - r, width: 2 * r, height: 2 * r, rx: 1 }, cls);
    if (shape === 'triangle') return sv('path', { d: 'M' + x + ',' + (y - r * 1.15) + 'L' + (x + r * 1.1) + ',' + (y + r * 0.85) + 'L' + (x - r * 1.1) + ',' + (y + r * 0.85) + 'Z' }, cls);
    if (shape === 'diamond') return sv('path', { d: 'M' + x + ',' + (y - r * 1.25) + 'L' + (x + r * 1.25) + ',' + y + 'L' + x + ',' + (y + r * 1.25) + 'L' + (x - r * 1.25) + ',' + y + 'Z' }, cls);
    return sv('circle', { cx: x, cy: y, r }, cls);
  }

  B.chart = (c, scope, env) => {
    const M = scope.M;
    if (c.kind === 'spark') return spark(scope, toList(c.series)[0] || {}, 'wv-spark--block', c);
    const kind = ['bar', 'line', 'area', 'pie', 'scatter'].includes(c.kind) ? c.kind : 'bar';
    const el = h('div', 'wv-chart wv-chart--' + kind + (c.density === 'compact' ? ' wv-compact' : ''));
    const legend = h('div', 'wv-legend', { hidden: true });
    const plot = h('div', 'wv-chart__plot');
    const tip = h('div', 'wv-tip', { hidden: true, role: 'status' });
    const none = text('div', 'wv-none wv-chart__none'); none.hidden = true;
    // No size until it is drawn: an svg without one takes the browser's 300 px and would push a narrow frame sideways.
    const svg = sv('svg', { class: 'wv-chart__svg', role: 'img', width: '0', height: '0' });
    plot.appendChild(svg); plot.appendChild(tip); plot.appendChild(none);
    // A pie's legend is above it, the donut at the start under it (one chart look, as Android draws it): "end" is the top.
    const asked = ['top', 'bottom', 'end', 'none'].includes(c.legend) ? c.legend : 'top';
    const where = kind === 'pie' && asked === 'end' ? 'top' : asked;
    if (where === 'bottom') { el.appendChild(plot); el.appendChild(legend); } else { el.appendChild(legend); el.appendChild(plot); }
    if (where === 'end') el.classList.add('wv-chart--lend');
    let model = null, width = 0, geo = null, pendingTip = false, marks = null, outside = null;
    const ctl = { svg: () => exportSvg(svg, plot), el: plot };
    if (typeof c.id === 'string') M.charts[c.id] = ctl;
    const draw = () => {
      hideTip();
      if (!model || !width) return;
      const ctx = scope.ctx;
      const empty0 = kind === 'pie' ? !model.slices.some((s) => s.value > 0) : !model.series.some((s) => (s.pts ? s.pts.length : s.ys.some((y) => y !== null)));
      setHidden(none, !empty0); setHidden(svg, empty0);
      setText(none, c.empty !== undefined ? evalText(c.empty, ctx) : 'Nothing to show');
      legendOf(model, legend, where, kind === 'pie', ctx, c);
      while (svg.firstChild) svg.removeChild(svg.firstChild);
      if (empty0) { svg.setAttribute('width', '0'); svg.setAttribute('height', '0'); svg.removeAttribute('viewBox'); plot.style.height = chartHeight(width, c.height) + 'px'; return; }
      geo = drawChart(svg, model, c, width, ctx);
      plot.style.height = geo.H + 'px';
      svg.setAttribute('viewBox', '0 0 ' + geo.W + ' ' + geo.H);
      svg.setAttribute('width', String(geo.W)); svg.setAttribute('height', String(geo.H));
      svg.setAttribute('aria-label', (model.series.length ? model.series.map((s) => s.name).join(', ') : model.slices.map((s) => s.label).join(', ')));
      if (pendingTip) { pendingTip = false; tipNow(); }
    };
    scope.bind((ctx) => chartModel(c, ctx), (m) => { model = m; draw(); });
    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(() => { const w = Math.floor(plot.clientWidth); if (w && w !== width) { width = w; draw(); } });
      ro.observe(plot); scope.on(() => ro.disconnect());
    } else { width = 320; draw(); }

    // The tooltip: only while a pointer is over the plot or a finger is down; nothing animates in or out.
    function hideTip() {
      setHidden(tip, true);
      if (marks) { marks.remove(); marks = null; }
      if (outside) { document.removeEventListener('pointerdown', outside, true); outside = null; }
    }
    function showAt(px, py, touch) {
      if (!geo || !geo.pick) return;
      const hit2 = geo.pick(px, py);
      if (!hit2) { hideTip(); return; }
      if (marks) marks.remove();
      marks = sv('g', { class: 'wv-chart__marks' });
      for (const mk of hit2.marks || []) marks.appendChild(mk);
      svg.appendChild(marks);
      empty(tip);
      if (hit2.title !== undefined) tip.appendChild(text('div', 'wv-tip__x', hit2.title));
      for (const r of hit2.rows) {
        const row = h('div', 'wv-tip__r');
        row.appendChild(h('span', 'wv-legend__sw wv-c-' + r.colour));
        row.appendChild(text('span', 'wv-tip__n', r.name));
        row.appendChild(text('span', 'wv-tip__v', r.value));
        tip.appendChild(row);
      }
      setHidden(tip, false);
      const tw = tip.offsetWidth, th = tip.offsetHeight;
      const x = clamp(px + 12 + tw > geo.W ? px - 12 - tw : px + 12, 0, Math.max(0, geo.W - tw));
      const y = clamp(py - th - 8 < 0 ? py + 12 : py - th - 8, 0, Math.max(0, geo.H - th));
      tip.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px)';
      if (touch && !outside) { outside = (e) => { if (!plot.contains(e.target)) hideTip(); }; document.addEventListener('pointerdown', outside, true); }
    }
    const local = (e) => { const r = svg.getBoundingClientRect(); const k = geo && r.width ? geo.W / r.width : 1; return [(e.clientX - r.left) * k, (e.clientY - r.top) * k]; };
    scope.listen(plot, 'pointermove', (e) => { if (e.pointerType === 'touch' && !e.buttons) return; const [x, y] = local(e); showAt(x, y, e.pointerType === 'touch'); });
    scope.listen(plot, 'pointerdown', (e) => { const [x, y] = local(e); showAt(x, y, e.pointerType !== 'mouse'); });
    scope.listen(plot, 'pointerleave', (e) => { if (e.pointerType === 'mouse' || e.pointerType === 'pen') hideTip(); });
    scope.on(hideTip);
    // The style page's "tooltip shown" sample: the tooltip at the first point that hits, once the chart has drawn.
    function tipNow() {
      if (!geo || !geo.pick) return false;
      for (const fy of [0.5, 0.4, 0.6, 0.3, 0.7]) for (const fx of [0.62, 0.5, 0.7, 0.4, 0.8]) {
        if (geo.pick(geo.W * fx, geo.H * fy)) { showAt(geo.W * fx, geo.H * fy, false); return true; }
      }
      return false;
    }
    if (typeof c.id === 'string') M.previews[c.id] = (st) => { if (st === 'tip' && !tipNow()) pendingTip = true; };
    return el;
  };

  function drawChart(svg, m, c, Wfull, ctx) {
    const kind = m.kind;
    const H = chartHeight(Wfull, c.height);
    const f = (v) => fmt(v, c.format, ctx);
    const xf = (v) => (m.xType === 'time' ? fmt(v, c.xFormat || 'date', ctx) : c.xFormat ? fmt(v, c.xFormat, ctx) : toText(v, ''));
    if (kind === 'pie') return drawPie(svg, m, c, Wfull, H, f);
    if (kind === 'bar' && c.horizontal) return drawHBars(svg, m, c, Wfull, f, xf);
    const add = (tag, a, cls) => { const e = sv(tag, a, cls); svg.appendChild(e); return e; };
    // y range
    let lo = Infinity, hi = -Infinity;
    const stacked = !!c.stacked && (kind === 'bar' || kind === 'area');
    const n = m.xs.length;
    if (stacked) {
      for (let i = 0; i < n; i++) { let p = 0, q = 0; for (const s of m.series) { const y = s.ys[i]; if (y === null || y === undefined) continue; if (y >= 0) p += y; else q += y; } hi = Math.max(hi, p); lo = Math.min(lo, q); }
    } else for (const s of m.series) for (const y of (s.pts ? s.pts.map((p) => p[1]) : s.ys)) if (y !== null && y !== undefined) { lo = Math.min(lo, y); hi = Math.max(hi, y); }
    for (const r of toList(c.ref)) { const v = num(evalValue(r && r.value, ctx)); if (v !== null) { lo = Math.min(lo, v); hi = Math.max(hi, v); } }
    if (typeof c.yMin === 'number') lo = c.yMin;
    if (typeof c.yMax === 'number') hi = c.yMax;
    // The y axis: 3 to 5 nice steps, from 0 for bars and areas; a line and a scatter over their data.
    const sc = niceTicks(lo, hi, (kind === 'bar' || kind === 'area') && typeof c.yMin !== 'number');
    if (typeof c.yMin === 'number') sc.lo = c.yMin;
    if (typeof c.yMax === 'number') sc.hi = c.yMax;
    // Axis labels as Android writes them: the chart's format, else compact ("60K"); the axis 36 wide at least, the plot
    // 4 short of the right edge (half a marker), so both clients fit the same labels at the same width.
    const yf = (v) => fmt(v, c.format || 'compact', ctx);
    const labels = sc.ticks.filter((t) => t >= sc.lo - 1e-9 && t <= sc.hi + 1e-9).map((t) => [t, yf(t)]);
    const left = Math.max(36, Math.ceil(Math.max(2, ...labels.map((l) => l[1].length)) * CH) + 8);
    const top = 6, bottom = 20, right = 4;
    const W = Wfull, pw = Math.max(10, W - left - right), ph = Math.max(10, H - top - bottom);
    const Y = (v) => top + ph - (v - sc.lo) / (sc.hi - sc.lo || 1) * ph;
    // x
    let xnums = null, xlo = 0, xhi = 1, xticks = null;
    if (kind === 'scatter' || m.xType !== 'category') {
      const raw = kind === 'scatter' && m.series.some((s) => s.pts) ? [].concat(...m.series.map((s) => (s.pts || []).map((p) => p[0]))) : m.xs;
      xnums = raw.map((x) => (m.xType === 'time' ? toTime(x, { utc: ctx.utc }) : num(x)));
      const fin = xnums.filter((x) => x !== null);
      xlo = Math.min(...fin); xhi = Math.max(...fin);
      if (!fin.length) { xlo = 0; xhi = 1; }
      // A scatter's x axis takes the same nice steps over its data; a line's runs from its first point to its last.
      if (kind === 'scatter') { const xs2 = niceTicks(xlo, xhi, false); xlo = xs2.lo; xhi = xs2.hi; xticks = xs2.ticks; }
      if (xlo === xhi) { xlo -= 1; xhi += 1; }
    }
    const band = pw / Math.max(1, n);
    const X = (i, xv) => {
      if (kind === 'bar' || !xnums) return left + band * i + band / 2;
      const v = xv !== undefined ? (m.xType === 'time' ? toTime(xv, { utc: ctx.utc }) : num(xv)) : xnums[i];
      return v === null ? null : left + (v - xlo) / (xhi - xlo) * pw;
    };
    // grid and axis
    for (const [t, l] of labels) {
      const y = Math.round(Y(t)) + 0.5;
      add('line', { x1: left, x2: left + pw, y1: y, y2: y }, Math.abs(t) < 1e-12 && sc.lo < 0 ? 'wv-axis-base' : 'wv-grid');
      add('text', { x: left - 6, y: y + 3.5, 'text-anchor': 'end' }, 'wv-axis').textContent = l;
    }
    const base = Math.round(Y(Math.max(sc.lo, Math.min(0, sc.hi)))) + 0.5;
    add('line', { x1: left, x2: left + pw, y1: base, y2: base }, 'wv-axis-base');
    // x labels. A scatter: at its nice ticks. Otherwise on data points: as many as fit (a label's width is its
    // characters at CH, and 12 between), the first and the last always, the rest at an even step (xLabelIndexes).
    if ((n || xnums) && !m.noX) {
      let xl;
      if (kind === 'scatter') xl = (xticks || []).map((v) => [left + (v - xlo) / (xhi - xlo || 1) * pw, m.xType === 'time' ? xf(v) : fmt(v, c.xFormat || 'compact', ctx)]);
      else {
        // Android's labelsFit: the plot's width over (the longest label's characters × 6.6 + 12), at least 1; a
        // category axis is one whose x is not a number or a time.
        const all = m.xs.map((x, i) => [X(i), xf(x)]);
        const wide0 = Math.max(1, ...all.map((p) => [...String(p[1])].length)) * CH + 12;
        xl = xLabelIndexes(n, Math.max(1, Math.floor(pw / wide0)), kind === 'bar' || !xnums).map((i) => all[i]);
      }
      const widest = Math.max(1, ...xl.map((p) => [...String(p[1])].length)) * CH + 12;
      xl.forEach(([x, l]) => {
        if (x === null || !l) return;
        const anchor = x - widest / 2 < 0 ? 'start' : x + widest / 2 > W ? 'end' : 'middle';
        add('text', { x: anchor === 'start' ? Math.max(0, x - 4) : x, y: H - 5, 'text-anchor': anchor }, 'wv-axis').textContent = l;
      });
    }
    const S = m.series.length;
    const pickRows = (i) => m.series.map((s) => ({ name: s.name, colour: s.colour, value: f(s.ys[i]) }));
    const surfaceRing = 'wv-mark';
    let pick = null;
    if (kind === 'bar') {
      const thick = stacked ? Math.min(24, band * 0.7) : Math.max(2, Math.min(24, (band * 0.7 - 2 * (S - 1)) / Math.max(1, S)));
      const groupW = stacked ? thick : thick * S + 2 * (S - 1);
      const direct = n * (stacked ? 1 : S) <= 4;
      for (let i = 0; i < n; i++) {
        const gx = left + band * i + (band - groupW) / 2;
        let pos = 0, neg = 0;
        m.series.forEach((s, j) => {
          const y = s.ys[i];
          // A segment of 0 is not drawn (no sliver, no tooltip row of its own in a stack).
          if (y === null || y === undefined || y === 0) return;
          let y0, y1;
          if (stacked) { const b0 = y >= 0 ? pos : neg; y0 = Y(b0); y1 = Y(b0 + y); if (y >= 0) pos += y; else neg += y; }
          else { y0 = Y(Math.max(sc.lo, Math.min(0, sc.hi))); y1 = Y(y); }
          const x = stacked ? gx : gx + j * (thick + 2);
          const isEnd = !stacked || j === m.series.length - 1 || m.series.slice(j + 1).every((t) => !t.ys[i]);
          let a = y0, b = y1;
          if (stacked && j > 0) { a = y >= 0 ? a - 1 : a + 1; b = y >= 0 ? b + 1 : b - 1; }
          if (Math.abs(b - a) < 0.5) return;
          add('path', { d: barPath(x, a, thick, b, isEnd ? 4 : 0) }, 'wv-bar wv-c-' + s.colour);
          if (direct) add('text', { x: x + thick / 2, y: y >= 0 ? y1 - 4 : y1 + 12, 'text-anchor': 'middle' }, 'wv-axis wv-bar__v').textContent = f(y);
        });
      }
      pick = (px) => {
        const i = Math.floor((px - left) / band);
        if (i < 0 || i >= n) return null;
        if (stacked) return { title: m.noX ? undefined : xf(m.xs[i]), rows: pickRows(i) };
        const gx = left + band * i + (band - groupW) / 2;
        const j = clamp(Math.floor((px - gx) / (thick + 2)), 0, S - 1);
        const s = m.series[j];
        return { title: m.noX ? undefined : xf(m.xs[i]), rows: [{ name: s.name, colour: s.colour, value: f(s.ys[i]) }] };
      };
    } else if (kind === 'line' || kind === 'area') {
      const stride = Math.max(1, Math.ceil(n / Math.max(1, pw)));
      const acc = new Array(n).fill(0);
      const tops = [];
      m.series.forEach((s, j) => {
        const pts = [];
        for (let i = 0; i < n; i += (i + stride >= n && i !== n - 1 ? (n - 1 - i) || 1 : stride)) {
          let y = s.ys[i];
          if (y === null || y === undefined) { pts.push(null); continue; }
          if (stacked) { acc[i] += y; y = acc[i]; }
          const x = X(i);
          if (x === null) { pts.push(null); continue; }
          pts.push([x, Y(y), i]);
        }
        tops.push(pts);
        const segs = []; let cur = [];
        for (const p of pts) { if (p) cur.push(p); else if (cur.length) { segs.push(cur); cur = []; } }
        if (cur.length) segs.push(cur);
        for (const seg of segs) {
          const d = seg.map((p, k) => (k ? 'L' : 'M') + p[0].toFixed(1) + ',' + p[1].toFixed(1)).join('');
          if (kind === 'area') {
            const under = stacked && j > 0 ? tops[j - 1].filter(Boolean).filter((p) => p[2] >= seg[0][2] && p[2] <= seg[seg.length - 1][2]).reverse() : null;
            const close = under && under.length ? under.map((p) => 'L' + p[0].toFixed(1) + ',' + p[1].toFixed(1)).join('') + 'Z' : 'L' + seg[seg.length - 1][0].toFixed(1) + ',' + base + 'L' + seg[0][0].toFixed(1) + ',' + base + 'Z';
            add('path', { d: d + close }, 'wv-area wv-c-' + s.colour);
          }
          add('path', { d, 'stroke-dasharray': DASHES[j % 4] || null }, 'wv-line wv-c-' + s.colour);
        }
        if (c.lastPoint) { const last = pts.filter(Boolean).pop(); if (last) add('circle', { cx: last[0], cy: last[1], r: 4 }, surfaceRing + ' wv-c-' + s.colour); }
      });
      pick = (px) => {
        let best = -1, bd = Infinity;
        for (let i = 0; i < n; i++) { const x = X(i); if (x === null) continue; const d = Math.abs(x - px); if (d < bd) { bd = d; best = i; } }
        if (best < 0 || px < left - 8 || px > left + pw + 8) return null;
        const x = X(best);
        const mk = [sv('line', { x1: x, x2: x, y1: top, y2: top + ph }, 'wv-cross')];
        let acc2 = 0;
        m.series.forEach((s) => { let y = s.ys[best]; if (y === null || y === undefined) return; if (stacked) { acc2 += y; y = acc2; } mk.push(sv('circle', { cx: x, cy: Y(y), r: 4 }, surfaceRing + ' wv-c-' + s.colour)); });
        return { title: m.noX ? undefined : xf(m.xs[best]), rows: pickRows(best), marks: mk };
      };
    } else if (kind === 'scatter') {
      const all = [];
      m.series.forEach((s, j) => {
        const pts = s.pts || s.ys.map((y, i) => [m.xs[i], y]);
        for (const [xv, y] of pts) {
          if (y === null || y === undefined) continue;
          const x = xnums ? X(0, xv) : null;
          if (x === null) continue;
          all.push([x, Y(y), s, xv, y]);
          add('g', null).appendChild(marker(MARKERS[j % 4], x, Y(y), 3, surfaceRing + ' wv-c-' + s.colour));
        }
      });
      pick = (px, py) => {
        let best = null, bd = 24 * 24;
        for (const p of all) { const d = (p[0] - px) * (p[0] - px) + (p[1] - py) * (p[1] - py); if (d < bd) { bd = d; best = p; } }
        if (!best) return null;
        const j = m.series.indexOf(best[2]);
        return { title: xf(best[3]), rows: [{ name: best[2].name, colour: best[2].colour, value: f(best[4]) }], marks: [marker(MARKERS[j % 4], best[0], best[1], 4, surfaceRing + ' wv-c-' + best[2].colour)] };
      };
    }
    for (const r of toList(c.ref)) {
      if (!isObj(r)) continue;
      const v = num(evalValue(r.value, ctx)); if (v === null) continue;
      const y = Y(v);
      add('line', { x1: left, x2: left + pw, y1: y, y2: y }, 'wv-ref');
      const label = (r.label !== undefined ? evalText(r.label, ctx) + ' ' : '') + f(v);
      add('text', { x: left + pw, y: y - 4, 'text-anchor': 'end' }, 'wv-axis wv-ref__t').textContent = label;
    }
    return { W, H, pick };
  }
  function drawHBars(svg, m, c, W, f, xf) {
    const add = (tag, a, cls) => { const e = sv(tag, a, cls); svg.appendChild(e); return e; };
    const n = m.xs.length, S = m.series.length;
    const rowH = Math.max(28, S > 1 && !c.stacked ? 12 + S * 6 : 28);
    const labelW = Math.min(Math.floor(W * 0.4), Math.ceil(Math.max(1, ...m.xs.map((x) => xf(x).length)) * 7) + 8);
    let max = 0;
    for (let i = 0; i < n; i++) { if (c.stacked) max = Math.max(max, m.series.reduce((a, s) => a + Math.max(0, s.ys[i] || 0), 0)); else for (const s of m.series) max = Math.max(max, s.ys[i] || 0); }
    const valueW = Math.ceil(Math.max(1, ...m.series.flatMap((s) => s.ys.map((y) => f(y).length))) * CH) + 8;
    const tx = labelW, tw = Math.max(10, W - labelW - valueW);
    for (let i = 0; i < n; i++) {
      const y0 = i * rowH;
      add('text', { x: 0, y: y0 + rowH / 2 + 4 }, 'wv-hbar__l').textContent = xf(m.xs[i]);
      const thick = S > 1 && !c.stacked ? 4 : 8;
      if (c.stacked || S === 1) {
        const ty = y0 + (rowH - thick) / 2;
        add('rect', { x: tx, y: ty, width: tw, height: thick, rx: thick / 2 }, 'wv-hbar__track');
        let acc = 0;
        m.series.forEach((s, j) => { const v = Math.max(0, s.ys[i] || 0); if (!v || !max) return; const w = v / max * tw; add('rect', { x: tx + acc / max * tw + (j ? 1 : 0), y: ty, width: Math.max(1, w - (j ? 2 : 0)), height: thick, rx: thick / 2 }, 'wv-bar wv-c-' + s.colour); acc += v; });
        const total = m.series.reduce((a, s) => a + (s.ys[i] || 0), 0);
        add('text', { x: W, y: y0 + rowH / 2 + 4, 'text-anchor': 'end' }, 'wv-hbar__v').textContent = f(total);
      } else {
        m.series.forEach((s, j) => {
          const ty = y0 + (rowH - S * 6) / 2 + j * 6;
          add('rect', { x: tx, y: ty, width: tw, height: 4, rx: 2 }, 'wv-hbar__track');
          const v = Math.max(0, s.ys[i] || 0);
          if (v && max) add('rect', { x: tx, y: ty, width: Math.max(1, v / max * tw), height: 4, rx: 2 }, 'wv-bar wv-c-' + s.colour);
        });
        add('text', { x: W, y: y0 + rowH / 2 + 4, 'text-anchor': 'end' }, 'wv-hbar__v').textContent = m.series.map((s) => f(s.ys[i])).join(' · ');
      }
    }
    const H = Math.max(rowH, n * rowH);
    return { W, H, pick: (px, py) => { const i = Math.floor(py / rowH); if (i < 0 || i >= n) return null; return { title: xf(m.xs[i]), rows: m.series.map((s) => ({ name: s.name, colour: s.colour, value: f(s.ys[i]) })) }; } };
  }
  function drawPie(svg, m, c, W, H, f) {
    const add = (tag, a, cls) => { const e = sv(tag, a, cls); svg.appendChild(e); return e; };
    const total = m.slices.reduce((n, s) => n + Math.max(0, s.value), 0);
    // The donut at the start, under the legend (the legend's own place is the chart's: top by default).
    const R = Math.max(10, Math.min(W, H) / 2 - 1), r0 = R * 0.6, cx = R + 1, cy = H / 2;
    let a = -Math.PI / 2;
    const parts = [];
    for (const s of m.slices) {
      const v = Math.max(0, s.value); if (!v || !total) continue;
      const da = v / total * Math.PI * 2;
      const a1 = a + da;
      const large = da > Math.PI ? 1 : 0;
      const p = (rad, ang) => (cx + rad * Math.cos(ang)).toFixed(2) + ',' + (cy + rad * Math.sin(ang)).toFixed(2);
      const d = da >= Math.PI * 2 - 1e-6
        ? 'M' + p(R, a) + 'A' + R + ',' + R + ' 0 1 1 ' + p(R, a + Math.PI) + 'A' + R + ',' + R + ' 0 1 1 ' + p(R, a) + 'M' + p(r0, a) + 'A' + r0 + ',' + r0 + ' 0 1 0 ' + p(r0, a + Math.PI) + 'A' + r0 + ',' + r0 + ' 0 1 0 ' + p(r0, a) + 'Z'
        : 'M' + p(R, a) + 'A' + R + ',' + R + ' 0 ' + large + ' 1 ' + p(R, a1) + 'L' + p(r0, a1) + 'A' + r0 + ',' + r0 + ' 0 ' + large + ' 0 ' + p(r0, a) + 'Z';
      add('path', { d, 'fill-rule': 'evenodd' }, 'wv-slice wv-c-' + s.colour);
      parts.push([a, a1, s]);
      a = a1;
    }
    // The hole: the sum of the values when the widget asks for its total, else nothing; never "100%" (shares add up
    // to it by themselves).
    if (c.total && c.format !== 'pct' && c.format !== 'pct1') add('text', { x: cx, y: cy + 5, 'text-anchor': 'middle' }, 'wv-pie__total').textContent = f(total);
    return { W, H, pick: (px, py) => {
      const dx = px - cx, dy = py - cy, rr = Math.sqrt(dx * dx + dy * dy);
      if (rr < r0 || rr > R) return null;
      let ang = Math.atan2(dy, dx); if (ang < -Math.PI / 2) ang += Math.PI * 2;
      const hitp = parts.find((q) => ang >= q[0] && ang < q[1]);
      if (!hitp) return null;
      const s = hitp[2];
      return { rows: [{ name: s.label, colour: s.colour, value: c.format === 'pct' ? format(s.value / total * 100, 'pct') : f(s.value) + ' · ' + format(s.value / total * 100, 'pct') }] };
    } };
  }
  /** Spark: a 2 px line in --t2 (or one series colour), no axes: the width × 24 under a metric, 44 × 14 in a chip. */
  function spark(scope, s, cls, c) {
    const wrap = h('span', 'wv-spark ' + (cls || ''));
    const W = 100, H = 24;
    const g = sv('svg', { class: 'wv-spark__svg', viewBox: '0 0 ' + W + ' ' + H, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
    const p = sv('path', { 'vector-effect': 'non-scaling-stroke' }, 'wv-spark__l wv-c-' + (s && typeof s.tone === 'string' ? s.tone : 't2'));
    g.appendChild(p); wrap.appendChild(g);
    scope.bind((ctx) => {
      let v;
      if (s && s.values !== undefined) v = typeof s.values === 'string' ? readPath(s.values, ctx) : s.values;
      else if (c && c.items !== undefined && s && s.y) v = toList(Array.isArray(c.items) ? c.items : readPath(c.items, ctx)).map((r) => (isObj(r) ? r[s.y] : null));
      return toList(v).map(num).slice(-2000);
    }, (ys) => {
      const fin = ys.filter((y) => y !== null);
      if (fin.length < 2) { p.setAttribute('d', ''); return; }
      const lo = Math.min(...fin), hi = Math.max(...fin), k = hi - lo || 1;
      const step = W / (ys.length - 1);
      let d = '', pen = false;
      ys.forEach((y, i) => { if (y === null) { pen = false; return; } d += (pen ? 'L' : 'M') + (i * step).toFixed(2) + ',' + (H - 2 - (y - lo) / k * (H - 4)).toFixed(2); pen = true; });
      p.setAttribute('d', d);
    });
    return wrap;
  }
  /** A drawn chart as a file of its own: the colours written in, on --bg1. */
  function exportSvg(svg, plot) {
    const copy = svg.cloneNode(true);
    const src = svg.querySelectorAll('*'), dst = copy.querySelectorAll('*');
    const cs = (e) => getComputedStyle(e);
    for (let i = 0; i < src.length; i++) {
      const st = cs(src[i]);
      const d = dst[i];
      d.removeAttribute('class');
      for (const k of ['fill', 'stroke']) { const v = st[k]; if (v && v !== 'none') d.setAttribute(k, v); else d.setAttribute(k, 'none'); }
      for (const k of ['stroke-width', 'fill-opacity', 'font-size', 'font-weight']) { const v = st.getPropertyValue(k); if (v) d.setAttribute(k, v); }
      if (src[i].tagName.toLowerCase() === 'text') d.setAttribute('font-family', 'Geist Mono, ui-monospace, monospace');
    }
    copy.setAttribute('xmlns', SVGNS);
    const bg = sv('rect', { x: 0, y: 0, width: '100%', height: '100%', fill: getComputedStyle(plot).getPropertyValue('--bg1').trim() || '#141518' });
    copy.insertBefore(bg, copy.firstChild);
    return new XMLSerializer().serializeToString(copy);
  }

  // ─── Diagrams ──────────────────────────────────────────────────────────
  // The limited SVG: parsed as XML, every element and attribute checked against the allowed list (the schema's),
  // token names turned into their values, then shown as an <img> of a data: URL, so nothing in it can run.

  const SVG_ELEMENTS = ['svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan', 'title', 'desc'];
  const SVG_ATTRS = ['viewBox', 'width', 'height', 'd', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'points', 'transform', 'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'fill-opacity', 'stroke-opacity', 'opacity', 'font-size', 'font-weight', 'text-anchor', 'dominant-baseline', 'xmlns', 'fill-rule', 'clip-rule'];
  const SVG_COLOURS = ['t1', 't2', 't3', 'line', 'line-2', 'bg0', 'bg1', 'bg2', 'bg3', 'ok', 'warn', 'bad'].concat(SERIES);
  // The token values written into a drawing: read from the page's root (where the tokens are set; a view being built
  // is not in the page yet, so its own style reads nothing), each falling back to the design system's value.
  const TOKEN_VALUES = { t1: '#e7e8eb', t2: '#a2a4ac', t3: '#6b6e77', line: 'rgba(230,232,238,.07)', 'line-2': 'rgba(230,232,238,.12)', bg0: '#0e0f11', bg1: '#141518', bg2: '#1a1b1f', bg3: '#212226', ok: '#5fb98a', warn: '#d6a24a', bad: '#d0736c', 'series-1': '#68b2ef', 'series-2': '#e5955d', 'series-3': '#52bfb9', 'series-4': '#e38ab5', 'series-5': '#b699eb', 'series-6': '#c0aa54', 'series-7': '#7dbd7f', 'series-8': '#e39096' };
  function svgTokens() {
    let st = null;
    try { st = getComputedStyle(document.documentElement); } catch (e) { st = null; }
    const out = {};
    for (const k of SVG_COLOURS) { const v = st ? st.getPropertyValue('--' + k).trim() : ''; out[k] = /^(#[0-9a-fA-F]{3,8}|rgba?\([^()]*\))$/.test(v) ? v : TOKEN_VALUES[k]; }
    return out;
  }
  function cleanSvg(src, tokens) {
    let doc;
    try { doc = new DOMParser().parseFromString(String(src || ''), 'image/svg+xml'); } catch (e) { return null; }
    const root = doc && doc.documentElement;
    if (!root || root.nodeName !== 'svg' || doc.getElementsByTagName('parsererror').length) return null;
    const walkEl = (el) => {
      for (const kid of Array.from(el.childNodes)) {
        if (kid.nodeType === 1) { if (!SVG_ELEMENTS.includes(kid.nodeName)) { el.removeChild(kid); continue; } walkEl(kid); }
        else if (kid.nodeType !== 3) el.removeChild(kid);
      }
      for (const a of Array.from(el.attributes)) {
        if (!SVG_ATTRS.includes(a.name)) { el.removeAttribute(a.name); continue; }
        if (a.name === 'fill' || a.name === 'stroke') {
          const v = a.value.trim();
          if (v === 'none') continue;
          // An <img> does not inherit the page's colour: currentColor is the text colour, written in.
          const k = v === 'currentColor' ? 't1' : v;
          if (SVG_COLOURS.includes(k) && tokens[k]) el.setAttribute(a.name, tokens[k]);
          else el.removeAttribute(a.name);
        }
      }
    };
    walkEl(root);
    root.setAttribute('xmlns', SVGNS);
    if (!root.getAttribute('font-family')) root.setAttribute('font-family', 'Geist, ui-sans-serif, system-ui, sans-serif');
    return new XMLSerializer().serializeToString(root);
  }
  B.svg = (c, scope) => {
    const fig = h('div', 'wv-svg');
    const img = h('img', 'wv-svg__i', { decoding: 'async' });
    if (typeof c.width === 'number') img.style.width = clamp(c.width, 24, 960) + 'px';
    fig.appendChild(img);
    scope.bind((ctx) => evalText(c.alt, ctx), (t) => setAttr(img, 'alt', t));
    scope.bind((ctx) => (typeof c.svg === 'string' && !c.svg.trim().startsWith('<') ? toText(readPath(c.svg, ctx), '') : c.svg), (s) => {
      const out = cleanSvg(s, svgTokens());
      if (out) img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(out);
      else img.removeAttribute('src');
    });
    return fig;
  };

  B.graph = (c, scope) => {
    const M = scope.M;
    const fig = h('div', 'wv-graph');
    const svg = sv('svg', { class: 'wv-graph__svg', role: 'img' });
    fig.appendChild(svg);
    const tips = h('div', 'wv-none'); tips.hidden = true; fig.appendChild(tips);
    scope.bind((ctx) => {
      const nodes = toList(Array.isArray(c.nodes) ? c.nodes : readPath(c.nodes, ctx)).filter(isObj).slice(0, 60);
      const edges = toList(Array.isArray(c.edges) ? c.edges : readPath(c.edges, ctx)).filter(isObj).slice(0, 120);
      return { nodes: nodes.map((n, i) => { const rc2 = makeCtxLike(ctx, n, i); return { id: n.id, title: evalText(n.title, rc2), sub: n.sub !== undefined ? evalText(n.sub, rc2) : '', tone: typeof n.tone === 'string' ? n.tone : resolveTone(n.tone, rc2), raw: n }; }), edges: edges.map((e) => ({ from: e.from, to: e.to, label: e.label !== undefined ? evalText(e.label, ctx) : undefined })) };
    }, (g) => {
      while (svg.firstChild) svg.removeChild(svg.firstChild);
      const L = layoutGraph(g.nodes.map((n) => ({ id: n.id, title: n.title, sub: n.sub || undefined, tone: n.tone })), g.edges, c.direction === 'tb' ? 'tb' : 'lr');
      setHidden(tips, !!L.nodes.length); setText(tips, 'Nothing to show'); setHidden(svg, !L.nodes.length);
      const pad = 2, W = L.width + pad * 2, H = L.height + pad * 2;
      svg.setAttribute('viewBox', -pad + ' ' + -pad + ' ' + W + ' ' + H);
      svg.setAttribute('width', String(W)); svg.setAttribute('height', String(H));
      svg.setAttribute('aria-label', g.nodes.map((n) => n.title).join(', '));
      const defs = sv('defs');
      const mk = sv('marker', { id: 'wv-arrow-' + (++graphSeq), viewBox: '0 0 8 8', refX: '7', refY: '4', markerWidth: '6', markerHeight: '6', orient: 'auto-start-reverse' });
      mk.appendChild(sv('path', { d: 'M0,0 L8,4 L0,8 Z' }, 'wv-graph__head'));
      defs.appendChild(mk); svg.appendChild(defs);
      for (const e of L.edges) {
        svg.appendChild(sv('path', { d: e.points.map((p, i) => (i ? 'L' : 'M') + p[0] + ',' + p[1]).join(''), 'marker-end': 'url(#' + mk.id + ')' }, 'wv-graph__edge'));
        if (e.label) {
          // As Android places it: the label's own width (11 px, 2 each side), at the middle of the edge's longest leg,
          // and never over the last 8 of the edge, where the arrowhead is.
          const w = labelWidth(e.label) + 4;
          const [x, y] = labelAt(e.points, w);
          svg.appendChild(sv('rect', { x: x - w / 2, y: y - 8, width: w, height: 16, rx: 4 }, 'wv-graph__lbg'));
          svg.appendChild(sv('text', { x, y: y + 4, 'text-anchor': 'middle' }, 'wv-graph__lt')).textContent = e.label;
        }
      }
      const byId = new Map(g.nodes.map((n) => [String(n.id), n]));
      for (const n of L.nodes) {
        const info = byId.get(n.id) || {};
        const act = c.action !== undefined || (info.raw && info.raw.action !== undefined);
        const gN = sv('g', act ? { tabindex: '0', role: 'button', 'aria-label': info.title } : null, 'wv-graph__node' + (act ? ' wv-graph__node--click' : ''));
        gN.appendChild(sv('rect', { x: n.x, y: n.y, width: n.w, height: n.h, rx: 8 }, 'wv-graph__box'));
        const dot = info.tone && info.tone !== 'default';
        if (dot) gN.appendChild(sv('circle', { cx: n.x + 15, cy: n.y + (info.sub ? 18 : n.h / 2), r: 3 }, 'wv-graph__dot wv-c-' + tone(info.tone)));
        const tx = n.x + 12 + (dot ? 14 : 0);
        gN.appendChild(sv('text', { x: tx, y: n.y + (info.sub ? 22 : n.h / 2 + 4.5) }, 'wv-graph__t')).textContent = info.title || '';
        if (info.sub) gN.appendChild(sv('text', { x: tx, y: n.y + 39 }, 'wv-graph__sub')).textContent = info.sub;
        if (act) {
          const go = () => { const rs = makeCtx(M, info.raw, 0); const sc = { M, ctx: rs }; runActions(M, sc, (info.raw && info.raw.action !== undefined) ? info.raw.action : c.action, { press: true }).then((r) => showFailure(fig, r)); };
          gN.addEventListener('click', go);
          gN.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); go(); } });
        }
        svg.appendChild(gN);
      }
    });
    return fig;
  };
  let graphSeq = 0;
  let measureCv = null;
  /** A label's width in the 11 px sans it is drawn in (measured, as Android measures it; else 6 a character). */
  function labelWidth(t) {
    try {
      if (!measureCv) measureCv = document.createElement('canvas').getContext('2d');
      const fam = (getComputedStyle(document.documentElement).getPropertyValue('--sans') || '').trim() || 'Geist, ui-sans-serif, system-ui, sans-serif';
      measureCv.font = '400 11px ' + fam;
      return Math.ceil(measureCv.measureText(String(t)).width);
    } catch (e) { return [...String(t)].length * 6; }
  }
  /** Where an edge's label of width w sits: the middle of its longest leg (Android's rule); on the leg into the node,
   *  moved back so its box stops 8 before the end and the arrowhead shows (as far as the leg allows). */
  function labelAt(pts, w) {
    if (pts.length < 2) return pts[0] || [0, 0];
    let best = 0, len = -1;
    for (let i = 0; i < pts.length - 1; i++) { const d = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]); if (d > len) { len = d; best = i; } }
    const a = pts[best], b = pts[best + 1];
    let k = 0.5;
    if (best === pts.length - 2 && len > 0) {
      // Along the leg, the box's far end at k·len + w/2 (a horizontal leg; a vertical one holds 16, so half that).
      const half = Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]) ? w / 2 : 8;
      k = Math.max(half / len, Math.min(0.5, (len - 8 - half) / len));
    }
    return [Math.round(a[0] + (b[0] - a[0]) * k), Math.round(a[1] + (b[1] - a[1]) * k)];
  }

  // ─── Inputs (4.5): every input saves to the widget's store ─────────────
  // Saving shows nothing unless it takes over 400 ms ("Saving…"); after such a wait "Saved" stays until the next edit
  // or 3 s (one timer, one change). A failed save is the field's error line with Retry; the field keeps its value.
  // A value saved elsewhere replaces what a field shows unless the person is editing it.

  const CHECK = {
    fill: 'Fill this in first', choose: 'Choose one first', add: 'Add one first',
    number: 'Enter a number', range: (a, b) => 'Enter a number from ' + a + ' to ' + b, least: (a) => 'Enter a number of at least ' + a, most: (b) => 'Enter a number of at most ' + b,
    min: (n) => 'At least ' + n + ' characters', max: (n) => 'At most ' + n + ' characters',
    email: 'Enter an email address', url: 'Enter a web address (https://…)', pattern: 'This is not in the right form',
    saving: 'Saving…', saved: 'Saved', notSaved: (r) => 'Not saved: ' + r,
    // The shell's own words for a failed upload (CrundiDS.uploadError: the reason said once).
    upload: (n, r) => (window.CrundiDS && typeof window.CrundiDS.uploadError === 'function' ? window.CrundiDS.uploadError(n, r) : 'Could not upload ' + n + ': ' + r),
  };
  let fieldSeq = 0;
  /** The field around a control: the label line (and its saving state at the end), the control, the error line. */
  function field(scope, c, env, cls) {
    const id = 'wv-f' + (++fieldSeq);
    const el = h('div', 'wv-fld' + (cls ? ' ' + cls : ''));
    addClasses(el, rc('wv-la', c.labelAt === undefined ? 'top' : c.labelAt));
    const head = h('div', 'wv-fld__head');
    const lab = h('label', 'wv-fld__l', { for: id, id: id + '-l' });
    head.appendChild(lab);
    const st = text('span', 'wv-fld__st'); st.hidden = true; st.setAttribute('aria-live', 'polite');
    head.appendChild(st);
    scope.bind((ctx) => evalText(c.label, ctx), (t) => setText(lab, t));
    const ctl = h('div', 'wv-fld__ctl');
    const err = h('div', 'wv-fld__err', { hidden: true, id: id + '-e', role: 'alert' });
    err.appendChild(icon('alert-triangle'));
    const errT = text('span', 'wv-fld__errt'); err.appendChild(errT);
    const retry = button('Retry', { ic: 'refresh', cls: 'wv-fld__retry' }); retry.hidden = true; err.appendChild(retry);
    let onRetry = null;
    retry.addEventListener('click', () => { if (onRetry) onRetry(); });
    el.appendChild(head); el.appendChild(ctl); el.appendChild(err);
    let stTimer = 0;
    const F = {
      el, id, head, lab, ctl, control: null,
      setError(words, retryFn) {
        setText(errT, words || ''); setHidden(err, !words); onRetry = retryFn || null; setHidden(retry, !retryFn);
        setClass(el, 'is-invalid', !!words);
        if (F.control) { setAttr(F.control, 'aria-invalid', words ? 'true' : null); setAttr(F.control, 'aria-describedby', words ? id + '-e' : null); }
      },
      setStatus(s, keep) {
        clearTimeout(stTimer); stTimer = 0;
        setText(st, s || ''); setHidden(st, !s);
        if (s === CHECK.saved && !keep) stTimer = setTimeout(() => { setHidden(st, true); setText(st, ''); }, 3000);
      },
      bindControl(node) { F.control = node; node.id = id; node.setAttribute('aria-labelledby', id + '-l'); if (c.required) node.setAttribute('aria-required', 'true'); },
    };
    scope.on(() => clearTimeout(stTimer));
    return F;
  }
  /** What every input shares: the key it binds, its draft, its saving, its check. ui: { put(v), disable(b), focus() }. */
  function inputCtl(scope, c, env, F, ui, kind) {
    const M = scope.M;
    const form = env.form;
    const path = typeof c.bind === 'string' ? c.bind : form && c.id ? 'store.' + form.id + '.' + c.id : c.id ? 'store.' + c.id : null;
    const local = !!path && path.startsWith('state.');
    let seq = 0, later = 0;
    const ctl = {
      id: c.id, path, c, F, kind, value: undefined, sent: null, dirty: false, editing: false, inForm: !!form,
      put(v) { ctl.value = v; ctl.sent = keyOf(v); ui.put(v); },
      set(v, how) {
        ctl.value = v;
        F.setError(''); F.setStatus('');
        if (!path) return;
        if (local) { ctl.sent = keyOf(v); setKey(M, path, v); return; }
        ctl.dirty = true;
        if (form) return;
        clearTimeout(later); later = 0;
        if (how === 'now') ctl.save();
        else if (how === 'later') later = setTimeout(() => ctl.save(), 800);
      },
      saveNow() { clearTimeout(later); later = 0; return ctl.dirty && !form ? ctl.save() : Promise.resolve({ ok: true }); },
      save() {
        if (!path || local) return Promise.resolve({ ok: true });
        // A blur and a change, or Enter and a blur, ask for the same save: the value the store has is not sent again.
        const k = keyOf(ctl.value);
        if (k === ctl.sent) { ctl.dirty = false; return Promise.resolve({ ok: true }); }
        ctl.sent = k;
        const mine = ++seq, t0 = Date.now();
        const slow = setTimeout(() => { if (mine === seq) F.setStatus(CHECK.saving); }, 400);
        return setKey(M, path, ctl.value).then((r) => {
          clearTimeout(slow);
          if (mine !== seq) return r;
          if (r && r.ok === false) { ctl.sent = null; F.setStatus(''); F.setError(CHECK.notSaved(r.error), () => ctl.save()); return r; }
          ctl.dirty = false;
          // A save that went (a Retry too) takes the last failure's line away.
          F.setError('');
          F.setStatus(Date.now() - t0 > 400 ? CHECK.saved : '');
          return { ok: true };
        });
      },
      /** The person leaves the field: what they typed is saved; with nothing of theirs left to save it shows what the key
       *  holds by now (another device may have changed it while they only stood in the field). */
      left() {
        ctl.editing = false;
        return ctl.saveNow().then(() => {
          if (!path || ctl.dirty || ctl.editing) return;
          const v = readPath(path, scope.ctx);
          if (keyOf(v) !== ctl.sent) ctl.put(v);
        });
      },
      check() { const w = checkValue(c, kind, ctl.value); F.setError(w || ''); return w; },
      focus() { if (ui.focus) ui.focus(); else if (F.control) F.control.focus(); },
      clear() { ctl.dirty = false; ctl.put(kind === 'choice' && c.multiple ? [] : kind === 'switch' ? false : null); },
    };
    if (path) scope.bind((ctx) => readPath(path, ctx), (v) => { if (ctl.dirty || ctl.editing || (ctl.stays && ctl.stays())) return; ctl.put(v); });
    if (c.disabled !== undefined && ui.disable) scope.bind((ctx) => evalCond(c.disabled, ctx), (d) => { ui.disable(d); setClass(F.el, 'is-disabled', d); });
    if (typeof c.id === 'string') M.inputs[c.id] = ctl; else M.inputs['$' + (++fieldSeq)] = ctl;
    if (typeof c.id === 'string') M.previews[c.id] = (st) => {
      if (st === 'saving') F.setStatus(CHECK.saving);
      else if (st === 'saved') F.setStatus(CHECK.saved, true);
      else if (st === 'failed') F.setError(CHECK.notSaved('the server cannot be reached'), () => ctl.save());
      else if (st === 'error') ctl.check();
      else if (st === 'disabled' && ui.disable) { ui.disable(true); setClass(F.el, 'is-disabled', true); }
      else if (ctl.more) ctl.more(st);
    };
    if (form) form.fields.push(ctl);
    scope.on(() => clearTimeout(later));
    return ctl;
  }
  const isBlank = (v) => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length) || v === false;
  function checkValue(c, kind, v) {
    const own = (w) => (c.error !== undefined && typeof c.error === 'string' ? c.error : w);
    if (isBlank(v) || (kind === 'rating' && !v)) {
      if (!c.required) return null;
      return own(['choice', 'rating', 'color', 'date'].includes(kind) ? CHECK.choose : ['file', 'draw', 'camera', 'mic'].includes(kind) ? CHECK.add : kind === 'switch' ? CHECK.choose : CHECK.fill);
    }
    if (kind === 'input' || kind === 'stepper' || kind === 'slider') {
      const isNum = c.kind === 'number' || kind !== 'input';
      if (isNum) {
        const n = num(v);
        if (n === null) return own(CHECK.number);
        const lo = num(c.min), hi = num(c.max);
        if ((lo !== null && n < lo) || (hi !== null && n > hi)) return own(lo !== null && hi !== null ? CHECK.range(lo, hi) : lo !== null ? CHECK.least(lo) : CHECK.most(hi));
      } else {
        const s = String(v);
        const n = [...s].length;
        if (num(c.minLength) !== null && n < c.minLength) return own(CHECK.min(c.minLength));
        if (num(c.maxLength) !== null && n > c.maxLength) return own(CHECK.max(c.maxLength));
        if (c.kind === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return own(CHECK.email);
        if (c.kind === 'url' && !/^https?:\/\/[^\s]+$/i.test(s)) return own(CHECK.url);
        if (typeof c.pattern === 'string') { try { if (!new RegExp('^(?:' + c.pattern + ')$').test(s)) return own(CHECK.pattern); } catch (e) { /* the lint compiles it */ } }
      }
    }
    return null;
  }

  // ─── Button and form ───────────────────────────────────────────────────

  function checkFields(M, ids) {
    let first = null;
    for (const id of toList(ids)) { const ctl = M.inputs[id]; if (ctl && ctl.check() && !first) first = ctl; }
    if (first) first.focus();
    return !first;
  }
  /** Runs `go` once every file and drawing of these fields that is on its way got there: now when none is, else busy
   *  until then. One that did not get there says why itself: it takes the keys and `go` is not run. */
  function filesFirst(M, ctls, busy, go) {
    const wait = ctls.filter((x) => x && x.moving && x.moving());
    if (!wait.length) { go(); return; }
    busy(true);
    Promise.all(wait.map((x) => x.whenThere())).then((there) => {
      if (M.dead) return;
      busy(false);
      const bad = wait[there.indexOf(false)];
      if (!bad) { go(); return; }
      bad.F.el.scrollIntoView({ block: 'nearest' });
      bad.focus();
    });
  }
  B.button = (c, scope, env) => {
    const M = scope.M;
    const variant = ['primary', 'default', 'ghost', 'danger'].includes(c.variant) ? (c.variant === 'default' ? '' : c.variant) : env.quiet ? 'ghost' : '';
    const sm = c.size === 'sm' || (c.size === undefined && !!env.quiet);
    const b = button('', { variant, sm, cls: 'wv-btn' });
    if (c.icon) b.appendChild(icon(c.icon));
    b.appendChild(spinner());
    const t = text('span', 'wv-btn__t'); b.appendChild(t);
    scope.bind((ctx) => evalText(c.label, ctx), busyAware(b, t));
    addClasses(b, rc('wv-block', c.block === undefined ? false : c.block, (x) => (x ? '1' : '0')));
    if (c.align && c.align !== 'start') b.classList.add('wv-self-' + c.align);
    if (c.disabled !== undefined) scope.bind((ctx) => evalCond(c.disabled, ctx), (d) => { b.disabled = !!d; });
    if (typeof c.id === 'string') M.previews[c.id] = (st) => { if (st === 'busy') setBusy(b, t, true); else if (st === 'disabled') b.disabled = true; };
    scope.listen(b, 'click', (e) => {
      e.stopPropagation();
      if (isBusy(b)) return;
      // What it asks for or takes along may still be on its way.
      const takes = toList(c.action).flatMap((a) => (isObj(a) ? toList(a.attach) : []));
      const files = toList(c.check).map((id) => M.inputs[id]).concat(Object.values(M.inputs).filter((x) => takes.includes(x.path)));
      const go = () => {
        if (c.check !== undefined && !checkFields(M, c.check)) return;
        setBusy(b, t, true);
        runActions(M, scope, c.action, { press: true, el: b, form: env.form }).then((r) => { setBusy(b, t, false); showFailure(b, r); });
      };
      filesFirst(M, files, (on) => setBusy(b, t, on), go);
    });
    return b;
  };
  B.form = (c, scope, env) => {
    const M = scope.M;
    const el = h('form', 'wv-form', { novalidate: true });
    const inner = h('div', 'wv-stack');
    gaps(inner, c.gap, 12);
    const form = { id: String(c.id || 'form'), fields: [] };
    M.forms[form.id] = form;
    kids(c.children, scope, Object.assign({}, env, { form, inGrid: false, inRow: false }), inner);
    el.appendChild(box(inner));
    const sub = isObj(c.submit) ? c.submit : { label: 'Save' };
    const foot = h('div', 'wv-form__foot');
    const b = button('', { variant: 'primary', sm: false, cls: 'wv-form__go' });
    b.type = 'submit';
    if (sub.icon) b.appendChild(icon(sub.icon));
    b.appendChild(spinner());
    const t = text('span', 'wv-btn__t'); b.appendChild(t);
    scope.bind((ctx) => evalText(sub.label, ctx), busyAware(b, t));
    foot.appendChild(b); el.appendChild(foot);
    const fail = h('div', 'wv-form__fail', { hidden: true }); el.appendChild(fail);
    form.save = () => {
      const obj = {}, other = [], sent = form.fields.map((f) => keyOf(f.value));
      for (const f of form.fields) {
        if (!f.path) continue;
        if (f.path === 'store.' + form.id + '.' + f.id) obj[f.id] = f.value === undefined ? null : f.value;
        else other.push(setKey(M, f.path, f.value));
      }
      const cur = has(M.store, form.id) ? M.store[form.id] : M.defs[form.id];
      const all = [Object.keys(obj).length ? saveStore(M, form.id, Object.assign({}, isObj(cur) ? cur : {}, obj)) : Promise.resolve({ ok: true })].concat(other);
      return Promise.all(all).then((rs) => { const bad = rs.find((r) => r && r.ok === false); if (!bad) form.fields.forEach((f, i) => { if (keyOf(f.value) === sent[i]) f.dirty = false; }); return bad || { ok: true }; });
    };
    /** quiet: the errors show and focus stays where it is (a sample on the style page, widget_render). */
    form.check = (quiet) => {
      let first = null;
      for (const f of form.fields) if (f.check() && !first) first = f;
      if (first && !quiet) first.focus();
      return !first;
    };
    form.submit = () => {
      if (isBusy(b)) return;
      setHidden(fail, true); empty(fail);
      filesFirst(M, form.fields, (on) => setBusy(b, t, on), send);
    };
    const send = async () => {
      if (!form.check()) return;
      setBusy(b, t, true);
      const sent = form.fields.map((f) => keyOf(f.value));
      const acts = toList(sub.action);
      let r = { ok: true };
      const saves = !acts.some((a) => isObj(a) && a.kind === 'save');
      if (saves) r = await form.save();
      if (r.ok !== false) r = await runActions(M, scope, acts, { form, press: true, el: b, done: saves && form.fields.some((f) => f.path) ? ['saved'] : [] });
      setBusy(b, t, false);
      if (r.ok === false) { fail.appendChild(alertLine('bad', r.line || 'Could not ' + (t.textContent || 'send').toLowerCase() + ': ' + r.error)); setHidden(fail, false); return; }
      // What was typed or chosen while it went stays.
      if (c.reset) form.fields.forEach((f, i) => { if (keyOf(f.value) === sent[i]) f.clear(); });
    };
    scope.listen(el, 'submit', (e) => { e.preventDefault(); form.submit(); });
    return el;
  };

  // ─── Text, number, email, address, many lines ──────────────────────────

  B.input = (c, scope, env) => {
    const kind = ['text', 'number', 'email', 'url', 'multiline'].includes(c.kind) ? c.kind : 'text';
    const F = field(scope, c, env, 'wv-fld--input');
    const multi = kind === 'multiline';
    const box2 = h('div', 'ds-field wv-field' + (multi ? ' wv-field--multi' : '') + (kind === 'number' ? ' wv-field--num' : ''));
    if (typeof c.width === 'number') box2.style.maxWidth = clamp(c.width, 24, 960) + 'px';
    const inp = multi ? h('textarea', 'ds-field__input wv-field__area', { rows: '2' }) : h('input', 'ds-field__input', { type: kind === 'number' ? 'text' : kind, inputmode: kind === 'number' ? 'decimal' : null, autocomplete: 'off' });
    if (c.placeholder !== undefined) scope.bind((ctx) => evalText(c.placeholder, ctx), (t) => setAttr(inp, 'placeholder', t || null));
    if (num(c.maxLength) !== null) inp.setAttribute('maxlength', String(c.maxLength));
    box2.appendChild(inp); F.ctl.appendChild(box2); F.bindControl(inp);
    const grow = () => { if (!multi) return; inp.style.height = 'auto'; inp.style.height = Math.min(inp.scrollHeight, 6 * 19.5 + 12) + 'px'; };
    const read = () => (kind === 'number' ? (inp.value.trim() === '' ? null : (num(inp.value.replace(/,/g, '')) ?? inp.value)) : inp.value);
    const ctl = inputCtl(scope, c, env, F, {
      put(v) { const s = v === undefined || v === null ? '' : String(v); if (inp.value !== s) { inp.value = s; grow(); } },
      disable(d) { inp.disabled = !!d; }, focus() { inp.focus(); },
    }, 'input');
    scope.listen(inp, 'focus', () => { ctl.editing = true; });
    scope.listen(inp, 'input', () => { grow(); ctl.set(read(), 'later'); });
    scope.listen(inp, 'blur', () => ctl.left());
    scope.listen(inp, 'keydown', (e) => {
      if (e.key !== 'Enter' || multi || e.isComposing) return;
      if (env.form) return; // a form submits on Enter by itself
      e.preventDefault(); ctl.saveNow();
    });
    return F.el;
  };

  // ─── Choice: segmented, pills, or a menu (a sheet on the phone) ────────

  B.choice = (c, scope, env) => {
    const M = scope.M;
    const F = field(scope, c, env, 'wv-fld--choice');
    const holder = h('div', 'wv-choice');
    F.ctl.appendChild(holder);
    let opts = [], value = c.multiple ? [] : null, disabled = false;
    let menu = null, trigger = null, group = null;
    const label = (o) => o.label;
    const chosen = (o) => (c.multiple ? toList(value).some((v) => same(v, o.value)) : same(value, o.value));
    let ctl = null;
    const pick = (o) => {
      if (c.multiple) { const list = toList(value).slice(); const i = list.findIndex((v) => same(v, o.value)); if (i >= 0) list.splice(i, 1); else list.push(o.value); value = list; }
      else value = o.value;
      paint(); ctl.set(value, 'now');
    };
    const styleOf = () => {
      if (c.style === 'segmented' && !c.multiple) return 'seg';
      if (c.style === 'pills') return 'pills';
      if (c.style === 'menu') return 'menu';
      if (c.multiple) return opts.length <= 8 ? 'pills' : 'menu';
      return opts.length <= 4 ? 'seg' : 'menu';
    };
    const btns = [];
    const paint = () => {
      for (const [b, o] of btns) { const on = chosen(o); setAttr(b, b.getAttribute('role') === 'radio' ? 'aria-checked' : b.classList.contains('ds-mi') ? 'aria-checked' : 'aria-pressed', on ? 'true' : 'false'); setClass(b, 'is-on', on); }
      if (group) tabStop(group);
      if (trigger) {
        const t = trigger.querySelector('.wv-choice__v');
        const sel = opts.filter(chosen);
        setText(t, c.multiple ? (sel.length ? (sel.length === 1 ? sel[0].label : sel.length + ' chosen') : 'Choose') : sel.length ? sel[0].label : 'Choose');
        setClass(trigger, 'is-placeholder', !sel.length);
      }
    };
    const draw = () => {
      empty(holder); btns.length = 0; trigger = group = null;
      if (menu) { menu.remove(); M.menus.splice(M.menus.indexOf(menu), 1); menu = null; }
      const st = styleOf();
      if (st === 'seg') {
        const seg = h('div', 'ds-seg wv-choice__seg', { role: 'radiogroup' });
        for (const o of opts) { const b = h('button', 'ds-seg__item', { type: 'button', role: 'radio' }); if (o.icon) b.appendChild(icon(o.icon)); b.appendChild(text('span', '', label(o))); b.addEventListener('click', () => pick(o)); seg.appendChild(b); btns.push([b, o]); }
        roving(group = seg);
        holder.appendChild(seg); F.bindControl(seg);
      } else if (st === 'pills') {
        const row = h('div', 'wv-pills', { role: 'group' });
        for (const o of opts) { const b = h('button', 'wv-pill', { type: 'button', 'aria-pressed': 'false' }); b.appendChild(icon('check', 'wv-pill__ck')); if (o.icon) b.appendChild(icon(o.icon)); b.appendChild(text('span', '', label(o))); b.addEventListener('click', () => pick(o)); row.appendChild(b); btns.push([b, o]); }
        roving(group = row, '.wv-pill');
        holder.appendChild(row); F.bindControl(row);
      } else {
        trigger = h('button', 'ds-pill ds-pill--select wv-choice__pill', { type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false' });
        trigger.appendChild(text('span', 'wv-choice__v', 'Choose'));
        trigger.appendChild(icon('chevron-down', 'ds-pill__chev'));
        holder.appendChild(trigger); F.bindControl(trigger);
        menu = h('div', 'ds ds-pop wv-pop', { hidden: true });
        const body = h('div', 'ds-pop__body wv-pop__list', { role: 'menu', 'aria-label': F.lab.textContent || 'Choose' });
        for (const o of opts) {
          const b = h('button', 'ds-mi', { type: 'button', role: c.multiple ? 'menuitemcheckbox' : 'menuitemradio', 'aria-checked': 'false' });
          b.appendChild(icon('check', 'ds-mi__tick'));
          const bd = h('span', 'ds-mi__body'); bd.appendChild(text('span', 'ds-mi__title', label(o))); b.appendChild(bd);
          b.addEventListener('click', () => { pick(o); if (!c.multiple && window.CrundiDS) window.CrundiDS.closePop(); });
          body.appendChild(b); btns.push([b, o]);
        }
        menu.appendChild(body);
        document.body.appendChild(menu); M.menus.push(menu);
        trigger.addEventListener('click', () => { if (disabled || !window.CrundiDS) return; window.CrundiDS.openPop(trigger, menu, { align: 'start', sheet: M.ctxInfo.platform === 'mobile' ? true : undefined }); });
      }
      for (const [b] of btns) b.disabled = disabled;
      if (trigger) trigger.disabled = disabled;
      paint();
    };
    scope.bind((ctx) => {
      if (Array.isArray(c.options)) return c.options.filter(isObj).map((o) => ({ value: o.value, label: evalText(o.label, ctx), icon: o.icon }));
      if (isObj(c.from)) return toList(readPath(c.from.items, ctx)).filter(isObj).map((r) => ({ value: r[c.from.value], label: toText(r[c.from.label], '') }));
      return [];
    }, (o) => { opts = o; draw(); });
    ctl = inputCtl(scope, c, env, F, {
      put(v) { value = c.multiple ? toList(v) : v === undefined ? null : v; paint(); },
      disable(d) { disabled = !!d; for (const [b] of btns) b.disabled = disabled; if (trigger) trigger.disabled = disabled; if (group) tabStop(group); },
      focus() { const b = trigger || (group && group.querySelector('[tabindex="0"]')) || (btns[0] && btns[0][0]); if (b) b.focus(); },
    }, 'choice');
    scope.on(() => { if (menu) menu.remove(); });
    return F.el;
  };

  // ─── Switch, slider, stepper, rating, colour ───────────────────────────

  B.switch = (c, scope, env) => {
    const F = field(scope, c, env, 'wv-fld--switch');
    const row = h('button', 'wv-switch', { type: 'button', role: 'switch', 'aria-checked': 'false' });
    const words = h('span', 'wv-switch__words');
    const line = h('span', 'wv-switch__line'); words.appendChild(line);
    const l = text('span', 'wv-switch__l'); line.appendChild(l);
    scope.bind((ctx) => evalText(c.label, ctx), (t) => setText(l, t));
    if (c.description !== undefined) { const d = text('span', 'wv-switch__d'); words.appendChild(d); scope.bind((ctx) => evalText(c.description, ctx), (t) => setText(d, t)); }
    row.appendChild(words);
    const swst = F.head.querySelector('.wv-fld__st'); swst.classList.add('wv-switch__st'); line.appendChild(swst);
    const sw = h('span', 'ds-switch', { 'aria-hidden': 'true' }); sw.appendChild(h('span', 'ds-switch__knob'));
    row.appendChild(sw);
    F.ctl.appendChild(row); F.head.hidden = true; F.control = row; row.id = F.id;
    let on = false;
    const ctl = inputCtl(scope, c, env, F, { put(v) { on = truthy(v); setAttr(row, 'aria-checked', on ? 'true' : 'false'); setClass(sw, 'is-on', on); }, disable(d) { row.disabled = !!d; }, focus() { row.focus(); } }, 'switch');
    scope.listen(row, 'click', () => { on = !on; setAttr(row, 'aria-checked', on ? 'true' : 'false'); setClass(sw, 'is-on', on); ctl.set(on, 'now'); });
    return F.el;
  };
  B.slider = (c, scope, env) => {
    const F = field(scope, c, env, 'wv-fld--slider');
    const lo = num(c.min) ?? 0, hi = num(c.max) ?? 100, step = num(c.step) || 1;
    const wrap = h('div', 'wv-slider');
    const r = h('input', 'wv-range', { type: 'range', min: String(lo), max: String(hi), step: String(step) });
    wrap.appendChild(r);
    const steps = Math.round((hi - lo) / step);
    if (steps > 0 && steps < 12) { const ticks = h('div', 'wv-slider__ticks', { 'aria-hidden': 'true' }); for (let i = 0; i <= steps; i++) { const t = h('span', 'wv-slider__tick'); t.style.left = (i / steps * 100) + '%'; ticks.appendChild(t); } wrap.appendChild(ticks); }
    const shown = c.showValue === false ? null : text('span', 'wv-slider__v');
    if (shown) F.head.appendChild(shown);
    F.ctl.appendChild(wrap); F.bindControl(r);
    const paint = (v) => { const n = num(v) ?? lo; r.style.setProperty('--wv-pct', clamp((n - lo) / (hi - lo || 1) * 100, 0, 100) + '%'); if (shown) setText(shown, c.format ? fmt(n, c.format, scope.ctx) : toText(n)); };
    const ctl = inputCtl(scope, c, env, F, { put(v) { const n = num(v); const s = String(n === null ? lo : clamp(n, lo, hi)); if (r.value !== s) r.value = s; paint(r.value); }, disable(d) { r.disabled = !!d; }, focus() { r.focus(); } }, 'slider');
    // Editing from the press to the release: a press that moves nothing ends there too, so new values reach it again.
    scope.listen(r, 'pointerdown', () => { ctl.editing = true; });
    // A moved slider's own change comes just after the pointer goes: only one that was held and not moved is left to look again.
    const release = () => { ctl.editing = false; setTimeout(() => { if (!ctl.editing) ctl.left(); }, 300); };
    scope.listen(r, 'pointerup', release); scope.listen(r, 'pointercancel', release); scope.listen(r, 'blur', release);
    scope.listen(r, 'input', () => { paint(r.value); ctl.value = Number(r.value); ctl.dirty = true; });
    scope.listen(r, 'change', () => { ctl.editing = false; ctl.set(Number(r.value), 'now'); });
    return F.el;
  };
  B.stepper = (c, scope, env) => {
    const F = field(scope, c, env, 'wv-fld--stepper');
    const lo = num(c.min), hi = num(c.max), step = num(c.step) || 1;
    const fbox = h('div', 'ds-field wv-field wv-field--step');
    const minus = iconButton('minus', 'Less'), plus = iconButton('plus', 'More');
    const inp = h('input', 'ds-field__input wv-step__n', { type: 'text', inputmode: 'decimal', autocomplete: 'off' });
    fbox.appendChild(minus); fbox.appendChild(inp); fbox.appendChild(plus);
    F.ctl.appendChild(fbox); F.bindControl(inp);
    let cur = null;
    const bound = (n) => { if (lo !== null) n = Math.max(lo, n); if (hi !== null) n = Math.min(hi, n); return Math.round(n / step) * step === n ? n : Number((Math.round(n / step) * step).toFixed(6)); };
    const paint = () => { const s = cur === null ? '' : toText(cur); if (inp.value !== s) inp.value = s; minus.disabled = cur !== null && lo !== null && cur <= lo; plus.disabled = cur !== null && hi !== null && cur >= hi; };
    const ctl = inputCtl(scope, c, env, F, { put(v) { cur = num(v); paint(); }, disable(d) { inp.disabled = minus.disabled = plus.disabled = !!d; }, focus() { inp.focus(); } }, 'stepper');
    const by = (d) => { cur = cur === null ? bound(lo !== null ? lo : 0) : bound(cur + d); paint(); ctl.set(cur, 'now'); };
    scope.listen(minus, 'click', () => by(-step));
    scope.listen(plus, 'click', () => by(step));
    scope.listen(inp, 'focus', () => { ctl.editing = true; });
    scope.listen(inp, 'change', () => { ctl.editing = false; const n = num(inp.value); cur = n === null ? null : bound(n); paint(); ctl.set(cur, 'now'); });
    scope.listen(inp, 'blur', () => ctl.left());
    return F.el;
  };
  B.rating = (c, scope, env) => {
    const F = field(scope, c, env, 'wv-fld--rating');
    const max = clamp(Math.round(num(c.max) || 5), 3, 10);
    const row = h('div', 'wv-rating', { role: 'radiogroup' });
    const stars = [];
    let cur = 0;
    for (let i = 1; i <= max; i++) {
      const b = h('button', 'wv-star', { type: 'button', role: 'radio', 'aria-label': i + ' of ' + max });
      b.appendChild(icon('star'));
      row.appendChild(b); stars.push(b);
    }
    roving(row, '.wv-star');
    F.ctl.appendChild(row); F.bindControl(row);
    const paint = () => { stars.forEach((b, i) => { setClass(b, 'is-on', i < cur); setAttr(b, 'aria-checked', i + 1 === cur ? 'true' : 'false'); }); tabStop(row); };
    const ctl = inputCtl(scope, c, env, F, { put(v) { cur = clamp(Math.round(num(v) || 0), 0, max); paint(); }, disable(d) { for (const b of stars) b.disabled = !!d; tabStop(row); }, focus() { (stars[Math.max(0, cur - 1)] || stars[0]).focus(); } }, 'rating');
    stars.forEach((b, i) => scope.listen(b, 'click', () => { cur = i + 1; paint(); ctl.set(cur, 'now'); }));
    return F.el;
  };
  const COLOURS = SERIES.concat(['t1', 't2', 't3']);
  const HEX = /^#[0-9a-fA-F]{6}$/;
  B.color = (c, scope, env) => {
    const F = field(scope, c, env, 'wv-fld--color');
    const row = h('div', 'wv-swatches', { role: 'radiogroup' });
    const list = toList(c.colors).filter((x) => typeof x === 'string' && (COLOURS.includes(x) || ['ok', 'warn', 'bad'].includes(x) || HEX.test(x)));
    const offer = list.length ? list : COLOURS;
    const sws = [];
    let cur = null;
    for (const col of offer) {
      const b = h('button', 'wv-sw' + (HEX.test(col) ? '' : ' wv-c-' + col), { type: 'button', role: 'radio', 'aria-label': col, title: col });
      if (HEX.test(col)) b.style.color = col;
      b.appendChild(h('span', 'wv-sw__in'));
      row.appendChild(b); sws.push([b, col]);
    }
    let hex = null, other = null;
    if (c.other) {
      other = h('button', 'wv-pill wv-sw__other', { type: 'button' }); other.appendChild(text('span', '', 'Other'));
      row.appendChild(other);
      const hb = h('div', 'ds-field wv-field wv-field--hex', { hidden: true });
      hex = h('input', 'ds-field__input wv-mono', { type: 'text', placeholder: '#rrggbb', maxlength: '7', 'aria-label': 'Colour as #rrggbb', autocomplete: 'off' });
      hb.appendChild(hex);
      F.ctl.appendChild(row); F.ctl.appendChild(hb);
      scope.listen(other, 'click', () => { setHidden(hb, false); hex.focus(); });
    } else F.ctl.appendChild(row);
    roving(row, '.wv-sw, .wv-sw__other');
    F.bindControl(row);
    const paint = () => {
      for (const [b, col] of sws) { const on = cur !== null && String(cur).toLowerCase() === col.toLowerCase(); setClass(b, 'is-on', on); setAttr(b, 'aria-checked', on ? 'true' : 'false'); }
      tabStop(row);
      if (hex && cur && HEX.test(cur) && !sws.some((s) => s[1].toLowerCase() === String(cur).toLowerCase())) { hex.value = cur; hex.parentNode.hidden = false; }
    };
    const ctl = inputCtl(scope, c, env, F, { put(v) { cur = typeof v === 'string' ? v : null; paint(); }, disable(d) { for (const [b] of sws) b.disabled = !!d; tabStop(row); }, focus() { (row.querySelector('[tabindex="0"]') || sws[0][0]).focus(); } }, 'color');
    for (const [b, col] of sws) scope.listen(b, 'click', () => { cur = col; paint(); ctl.set(col, 'now'); });
    if (hex) scope.listen(hex, 'change', () => { const v = hex.value.trim(); if (HEX.test(v)) { cur = v.toLowerCase(); paint(); ctl.set(cur, 'now'); } else F.setError(CHECK.pattern); });
    return F.el;
  };

  // ─── Date and time: our own calendar in a popover (a sheet on the phone) ───

  B.date = (c, scope, env) => {
    const M = scope.M;
    const kind = ['date', 'time', 'datetime'].includes(c.kind) ? c.kind : 'date';
    const F = field(scope, c, env, 'wv-fld--date');
    const trig = h('button', 'ds-field wv-field wv-field--date', { type: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' });
    trig.appendChild(icon(kind === 'time' ? 'clock' : 'calendar'));
    const shown = h('span', 'wv-date__v'), dayEl = text('span', ''), timeEl = text('span', 'wv-mono');
    shown.appendChild(dayEl); shown.appendChild(timeEl); trig.appendChild(shown);
    F.ctl.appendChild(trig); F.bindControl(trig);
    let cur = null;
    // The date picker's words (design system): "Thu 24 Dec 2026", a time in mono after it, "Not set".
    const show = () => {
      const d = typeof cur === 'string' ? cur : '', m = kind === 'time' ? null : /^(\d{4})-(0[1-9]|1[0-2])-(\d{2})/.exec(d);
      const day = m ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(m[0]).getUTCDay()] + ' ' + Number(m[3]) + ' ' + MONTHS[Number(m[2]) - 1] + ' ' + m[1] : '';
      const time = kind === 'date' ? '' : (/(\d{2}):(\d{2})/.exec(d) || [])[0] || '';
      setText(dayEl, !cur ? 'Not set' : day || time ? day + (day && time ? ', ' : '') : toText(cur)); setText(timeEl, cur ? time : '');
      setClass(trig, 'is-placeholder', !cur);
    };
    const pop = h('div', 'ds ds-pop wv-pop wv-pop--date', { role: 'dialog', hidden: true, 'aria-label': kind === 'time' ? 'Choose a time' : 'Choose a date' });
    const pbody = h('div', 'ds-pop__body wv-pop__date');
    pop.appendChild(pbody);
    document.body.appendChild(pop); M.menus.push(pop);
    let hh = null, mm = null;
    const commit = (v) => { cur = v; show(); ctl.set(cur, 'now'); };
    const dayPart = () => (typeof cur === 'string' && /^\d{4}-\d{2}-\d{2}/.test(cur) ? cur.slice(0, 10) : null);
    const timePart = () => (hh && mm && /^\d{1,2}$/.test(hh.value) && /^\d{1,2}$/.test(mm.value) ? pad2(clamp(Number(hh.value), 0, 23)) + ':' + pad2(clamp(Number(mm.value), 0, 59)) : null);
    const popScope = scope.child();
    // The sheet's header (owner, 20 Dec): the field's label as its title at the start, Clear at the end.
    const phead = h('div', 'wv-pop__head');
    const ptitle = text('span', 'wv-pop__t', kind === 'time' ? 'Time' : 'Date');
    phead.appendChild(ptitle); pbody.appendChild(phead);
    if (c.label !== undefined) scope.bind((ctx) => evalText(c.label, ctx), (v) => setText(ptitle, v || (kind === 'time' ? 'Time' : 'Date')));
    if (kind !== 'time') {
      pbody.appendChild(calendarGrid(popScope, {
        month: () => dayPart() || scope.ctx.now, selected: () => dayPart(),
        min: c.min !== undefined ? (ctx) => evalValue(c.min, ctx) : null, max: c.max !== undefined ? (ctx) => evalValue(c.max, ctx) : null,
        onPick: (k) => { if (kind === 'date') { commit(k); if (window.CrundiDS) window.CrundiDS.closePop(); } else { const t = timePart() || '09:00'; commit(k + 'T' + t); } popScope.rerun(); },
      }));
    }
    if (kind !== 'date') {
      // The hour and minute fields, compact and centred, a value in them (never placeholder grey); Done full width under.
      const tr = h('div', 'wv-time');
      hh = h('input', 'ds-field__input wv-time__f', { type: 'text', inputmode: 'numeric', maxlength: '2', 'aria-label': 'Hours', value: '09' });
      mm = h('input', 'ds-field__input wv-time__f', { type: 'text', inputmode: 'numeric', maxlength: '2', 'aria-label': 'Minutes', value: '00' });
      const fh = h('div', 'ds-field wv-field wv-field--time'); fh.appendChild(hh);
      const fm = h('div', 'ds-field wv-field wv-field--time'); fm.appendChild(mm);
      tr.appendChild(fh); tr.appendChild(text('span', 'wv-time__sep', ':')); tr.appendChild(fm);
      const done = button('Done', { variant: 'primary', sm: false, cls: 'wv-time__done' });
      pbody.appendChild(tr); pbody.appendChild(done);
      scope.listen(done, 'click', () => {
        const t = timePart();
        if (!t) { F.setError('Enter a time from 00:00 to 23:59'); return; }
        commit(kind === 'time' ? t : (dayPart() || dayKey(scope.ctx.now, M.utc)) + 'T' + t);
        if (window.CrundiDS) window.CrundiDS.closePop();
      });
    }
    const clear = button('Clear', { variant: 'ghost', cls: 'wv-pop__clear' });
    phead.appendChild(clear);
    scope.listen(clear, 'click', () => { commit(null); popScope.rerun(); if (window.CrundiDS) window.CrundiDS.closePop(); });
    const ctl = inputCtl(scope, c, env, F, {
      put(v) { cur = v === undefined ? null : v; show(); const m = /(\d{2}):(\d{2})/.exec(typeof cur === 'string' ? cur : ''); if (hh) { hh.value = m ? m[1] : '09'; mm.value = m ? m[2] : '00'; } popScope.rerun(); },
      disable(d) { trig.disabled = !!d; }, focus() { trig.focus(); },
    }, 'date');
    scope.listen(trig, 'click', () => { if (window.CrundiDS) window.CrundiDS.openPop(trig, pop, { align: 'start', sheet: M.ctxInfo.platform === 'mobile' ? true : undefined }); });
    scope.on(() => pop.remove());
    return F.el;
  };

  // ─── Captures (4.7): file, draw, camera, mic ───────────────────────────
  // Each is uploaded once and kept with the widget; the store key gets { ref, name, size, mime, at } (a recording also
  // its `seconds`; a list when multiple). While uploading the row shows the name, the size and a 4 bar; a failure is
  // the alert line with Retry.

  const MB = 1048576;
  const sizeText = (n) => format(n, 'bytes');
  /** A file's name as it is kept or saved (scripts/fixtures/native-widgets/safe-names.json, the one rule of the server's safeFileName and Android's Capture.safeName):
   *  letters, their marks (vowel signs, accents) and digits of any script, '.', '-' and '_' stay, anything else is '_'; at most 80 (UTF-16 units), a cut
   *  keeping the extension (its last '.' and up to 15 after it); nothing or only dots is "file". */
  function safeName(s) {
    let n = String(s == null || s === '' ? 'file' : s).replace(/[^\p{L}\p{M}\p{N}._-]/gu, '_');
    if (n.length > 80) {
      const dot = n.lastIndexOf('.');
      const ext = dot > 0 && n.length - dot <= 16 ? n.slice(dot) : '';
      n = n.slice(0, 80 - ext.length) + ext;
    }
    return /^\.*$/.test(n) ? 'file' : n;
  }
  // What a name's ending says a file is, as every client reads it (scripts/fixtures/native-widgets/file-rules.json).
  const KINDS = {};
  for (const [family, ends] of Object.entries({
    image: 'png jpg:jpeg jpeg gif webp svg:svg+xml bmp ico:x-icon avif heic heif tif:tiff tiff',
    audio: 'mp3:mpeg m4a:mp4 aac ogg oga:ogg opus:ogg wav flac aiff wma:x-ms-wma',
    video: 'mp4 m4v:mp4 mov:quicktime webm mkv:x-matroska avi:x-msvideo wmv:x-ms-wmv',
    text: 'csv tsv:tab-separated-values txt:plain log:plain md:markdown html htm:html',
    application: 'pdf json jsonl:x-ndjson xml zip gz:gzip tar:x-tar db:vnd.sqlite3 sqlite:vnd.sqlite3',
  })) for (const e of ends.split(' ')) { const [end, sub] = e.split(':'); KINDS[end] = family + '/' + (sub || end); }
  const kindOf = (name, type) => { const end = /\.([^.]*)$/.exec(String(name)); return (end && has(KINDS, end[1].toLowerCase()) && KINDS[end[1].toLowerCase()]) || String(type || '').toLowerCase().split(';')[0].trim(); };
  /** Why a file field (its accept and maxSize) does not take this file; "" when it does. */
  function fileRefusal(c, name, type, size) {
    const low = String(name).toLowerCase(), kind = kindOf(name, type);
    const says = (word, k) => word === '*/*' || word === '*' || word === k || (word.endsWith('/*') && k.startsWith(word.slice(0, -1)));
    const accept = typeof c.accept === 'string' ? c.accept.split(',').map((a) => a.trim().toLowerCase()).filter(Boolean) : [];
    const fits = (a) => (a.startsWith('.') ? low.endsWith(a) : kind ? says(a, kind) : says(a, '') || !Object.values(KINDS).some((k) => says(a, k)));
    if (accept.length && !accept.some(fits)) return 'it is not a kind this takes';
    const most = /^video\//.test(kind) ? 60 * MB : Math.min(20 * MB, num(c.maxSize) || 20 * MB);
    return size > most ? 'it is larger than ' + (most % MB ? sizeText(most) : most / MB + ' MB') : '';
  }
  function captureCtl(scope, c, env, F, kind) {
    const M = scope.M;
    const list = h('div', 'wv-files'), refused = h('div', 'wv-refused');
    F.ctl.appendChild(list); F.ctl.appendChild(refused);
    let files = [], pad = null, waits = [];
    const going = new Set(); // what is on its way or did not get there: { failed, stop() }
    const rowOf = (f, state) => {
      const r = h('div', 'wv-file' + (state ? ' is-' + state : ''));
      r.appendChild(icon(/^image\//.test(f.mime || '') ? 'image' : /^audio\//.test(f.mime || '') ? 'music' : /^video\//.test(f.mime || '') ? 'film' : 'file', 'wv-file__ic'));
      const words = h('span', 'wv-file__words');
      words.appendChild(text('span', 'wv-file__n', f.name || 'file'));
      // A recording's length (its `seconds`) before its size: "0:12 · 48 KB", as Android writes it.
      const sub = [typeof f.seconds === 'number' && Number.isFinite(f.seconds) ? mmss(f.seconds) : '', typeof f.size === 'number' ? sizeText(f.size) : ''].filter(Boolean).join(' · ');
      words.appendChild(text('span', 'wv-file__s', sub));
      r.appendChild(words);
      return r;
    };
    // The recordings' players: one stop for all of them when the rows are drawn again and when the widget goes.
    const players = new Set();
    const stopPlayers = () => { for (const p of players) { try { p.pause(); p.removeAttribute('src'); } catch (e) { /* gone */ } } players.clear(); };
    scope.on(stopPlayers);
    const ctl = inputCtl(scope, c, env, F, {
      put(v) { files = toList(v).filter((x) => isObj(x) && x.ref); draw(); if (pad) pad.follow(files.length ? files[0].ref : ''); },
      disable(d) { setClass(F.el, 'is-disabled', !!d); },
    }, kind);
    function draw() {
      stopPlayers();
      for (const n of Array.from(list.children)) if (!n.classList.contains('is-uploading') && !n.classList.contains('is-failed')) n.remove();
      for (const f of files) {
        const r = rowOf(f);
        if (kind === 'mic') {
          const url = fileUrl(M, f.ref);
          const pl = iconButton('play', 'Play');
          let a = null;
          const setPl = (on) => { empty(pl); pl.appendChild(icon(on ? 'pause' : 'play')); setAttr(pl, 'title', on ? 'Pause' : 'Play'); setAttr(pl, 'aria-label', on ? 'Pause' : 'Play'); };
          const unfail = () => { const x = r.querySelector(':scope > .wv-alert'); if (x) x.remove(); };
          const failed = () => {
            if (a) { const x = a; a = null; players.delete(x); x.pause(); x.removeAttribute('src'); }
            setPl(false); unfail();
            r.appendChild(alertLine('bad', 'Could not play ' + (f.name || 'the sound') + ': it could not be fetched', 'Retry', () => { unfail(); go(); }));
          };
          const go = () => {
            if (!url) return;
            if (!a) {
              const x = a = new Audio(url);
              players.add(x);
              x.addEventListener('play', () => setPl(true)); x.addEventListener('pause', () => setPl(false)); x.addEventListener('ended', () => setPl(false));
              x.addEventListener('error', () => { if (a === x) failed(); });
            }
            const mine = a;
            playing(M, { stop: () => mine.pause() });
            mine.play().catch((e) => { if (a !== mine) return; if (e && (e.name === 'AbortError' || e.name === 'NotAllowedError')) setPl(false); else failed(); });
          };
          pl.addEventListener('click', () => { if (a && !a.paused) a.pause(); else { unfail(); go(); } });
          r.insertBefore(pl, r.firstChild); r.removeChild(r.querySelector('.wv-file__ic'));
        } else if (/^image\//.test(f.mime || '')) {
          const url = fileUrl(M, f.ref);
          if (url) { const im = h('img', 'wv-file__thumb', { alt: f.name || '', src: url, loading: 'lazy' }); r.replaceChild(im, r.querySelector('.wv-file__ic')); }
        }
        const rm = iconButton('x', 'Remove ' + (f.name || 'file'));
        rm.addEventListener('click', () => { files = files.filter((x) => x !== f); draw(); if (pad) pad.follow(''); ctl.set(c.multiple ? files.slice() : files[0] || null, 'now'); });
        r.appendChild(rm);
        list.appendChild(r);
      }
    }
    ctl.more = (st) => {
      if (st !== 'uploading' && st !== 'upload-failed') { if (ctl.media) ctl.media(st); return; }
      // The specimen's file is what the control makes: a camera in video mode a clip (the film icon).
      const clipNow = kind === 'camera' && c.mode === 'video';
      const nm = kind === 'mic' ? 'recording.webm' : kind === 'draw' ? 'drawing.png' : clipNow ? 'clip.mp4' : kind === 'camera' ? 'photo.jpg' : 'notes.pdf';
      const r = rowOf({ name: nm, size: 1258291, mime: kind === 'mic' ? 'audio/webm' : kind === 'file' ? 'application/pdf' : clipNow ? 'video/mp4' : kind === 'camera' ? 'image/jpeg' : 'image/png' }, st === 'uploading' ? 'uploading' : 'failed');
      r.appendChild(iconButton('x', 'Remove ' + nm, { cls: 'wv-file__rm' }));
      if (st === 'uploading') { const bar = h('span', 'wv-file__bar'), fill = h('span', 'wv-file__fill'); fill.style.width = '40%'; bar.appendChild(fill); r.appendChild(bar); }
      else { r.appendChild(alertLine('bad', CHECK.upload(nm, 'the server cannot be reached'), 'Retry', () => {})); }
      list.appendChild(r);
    };
    // ─── What is on its way ───
    // Its key takes a file though the field is gone by then; a form's field has no key of its own to go to.
    const keeps = ctl.keeps = !env.form && !!ctl.path && ctl.path.startsWith('store.');
    ctl.moving = () => [...going].some((g) => !g.failed) || !!(pad && pad.moving());
    ctl.stopAll = () => { for (const g of [...going]) g.stop(); };
    /** Once nothing is on its way: whether all of it got there. A drawing not sent yet is sent now. */
    ctl.whenThere = () => new Promise((res) => { waits.push(res); if (pad) pad.save(); told(); });
    function told(failed) {
      if (ctl.moving()) return;
      const w = waits; waits = [];
      for (const f of w) f(!failed && !going.size);
      // Its key may have had another drawing meanwhile. A form's field waits for its form.
      if (!pad || !keeps || ctl.dirty || M.dead) return;
      const v = readPath(ctl.path, scope.ctx);
      if (keyOf(v) !== ctl.sent) ctl.put(v);
    }
    ctl.missed = () => told(true);
    /** The lines of what was not taken: [[name, why], …]; they stay until the next choice. */
    ctl.refuse = (all) => {
      empty(refused);
      for (const [n, why] of all) { const l = h('div', 'wv-fld__err', { role: 'alert' }); l.appendChild(icon('alert-triangle')); l.appendChild(text('span', 'wv-fld__errt', CHECK.upload(n, why))); refused.appendChild(l); }
    };
    /** Its key holds nothing, and nothing is on its way there. */
    ctl.wipe = () => { ctl.stopAll(); ctl.refuse([]); files = []; draw(); if (ctl.value) ctl.set(null, 'now'); told(); };
    const clear = ctl.clear;
    ctl.clear = () => { ctl.stopAll(); ctl.refuse([]); if (pad) pad.show(''); clear(); told(); };
    ctl.setPad = (p) => { pad = p; F.ctl.appendChild(list); F.ctl.appendChild(refused); p.follow(files.length ? files[0].ref : ''); };
    // A drawing on its way is not taken away by what its key holds meanwhile.
    ctl.stays = () => !!pad && ctl.moving();
    scope.on(() => { if (!keeps) ctl.stopAll(); });
    /** One capture, as it was made. */
    ctl.upload = (blob, name, mime, seconds) => {
      ctl.refuse([]); F.setError('');
      const nm = safeName(name), why = fileRefusal({ maxSize: c.maxSize }, '', mime, blob.size);
      if (why) ctl.refuse([[nm, why]]); else send(blob, nm, mime, seconds);
      if (why) ctl.missed();
    };
    /** Files chosen, dropped or pasted: each one that is right is sent, each other says why not. */
    ctl.take = (all, folders) => {
      const bad = [];
      ctl.refuse([]); F.setError('');
      for (const f of c.multiple ? all : all.slice(0, 1)) {
        const nm = safeName(f.name), why = folders && folders.includes(f) ? 'it is a folder' : fileRefusal(c, nm, f.type, f.size);
        if (why) bad.push([nm, why]); else send(f, nm, f.type || kindOf(nm) || 'application/octet-stream');
      }
      ctl.refuse(bad);
    };
    /** Its row while it goes, then the store key. `seconds`: a recording's length, kept beside { ref, name, size, mime,
     *  at } as Android keeps it. A field of one file goes by the last one given. */
    function send(blob, nm, mime, seconds) {
      const secs = typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 0 ? Math.round(seconds) : undefined;
      if (!c.multiple) ctl.stopAll();
      const r = rowOf({ name: nm, size: blob.size, mime, seconds: secs }, 'uploading');
      // Remove, while it goes as after a failure (Android's pending row): the request stops and the row goes.
      let ac = null, gone = false;
      const g = { failed: false, stop() { gone = true; going.delete(g); if (ac) { try { ac.abort(); } catch (e) { /* done already */ } } r.remove(); } };
      going.add(g);
      const rm = iconButton('x', 'Remove ' + nm, { cls: 'wv-file__rm' });
      rm.addEventListener('click', () => { g.stop(); told(); });
      r.appendChild(rm);
      const bar = h('span', 'wv-file__bar'), fill = h('span', 'wv-file__fill'); bar.appendChild(fill);
      r.appendChild(bar);
      list.appendChild(r);
      const go = () => {
        g.failed = false; setClass(r, 'is-failed', false); setClass(r, 'is-uploading', true); fill.style.width = '0%';
        const err = r.querySelector('.wv-alert'); if (err) err.remove();
        if (typeof M.o.upload !== 'function') { fail('this page cannot keep files'); return; }
        ac = typeof AbortController === 'function' ? new AbortController() : null;
        Promise.resolve().then(() => M.o.upload(blob, { name: nm, mime, signal: ac ? ac.signal : undefined, onProgress: (p) => { if (!gone) fill.style.width = clamp(p * 100, 0, 100) + '%'; } })).then((res) => {
          if (gone) return;
          const f = res && res.file ? res.file : res;
          if (!res || res.ok === false || !isObj(f) || !f.ref) { fail(words(res, 'the server did not keep it')); return; }
          going.delete(g); r.remove();
          const kept = { ref: f.ref, name: f.name || nm, size: f.size !== undefined ? f.size : blob.size, mime: f.mime || mime, at: f.at !== undefined ? f.at : Date.now() };
          if (secs !== undefined) kept.seconds = secs;
          if (pad) pad.kept(kept.ref);
          files = c.multiple ? files.concat([kept]) : [kept];
          draw();
          ctl.set(c.multiple ? files.slice() : kept, 'now');
          told();
        }, (e) => fail(words(e)));
      };
      const fail = (why) => {
        if (gone) return;
        g.failed = true; setClass(r, 'is-uploading', false); setClass(r, 'is-failed', true);
        r.appendChild(alertLine('bad', CHECK.upload(nm, why), 'Retry', go));
        told();
      };
      go();
    }
    return ctl;
  }
  function picker(accept, multiple, onFiles) {
    const inp = h('input', 'wv-offscreen', { type: 'file', accept: accept || null, multiple: multiple || null, tabindex: '-1', 'aria-hidden': 'true' });
    inp.addEventListener('change', () => { const fs = Array.from(inp.files || []); inp.value = ''; if (fs.length) onFiles(fs); });
    return inp;
  }

  B.file = (c, scope, env) => {
    const F = field(scope, c, env, 'wv-fld--file');
    const choose = button('Choose a file', { ic: 'paperclip', cls: 'wv-file__choose' });
    const ctl = captureCtl(scope, c, env, F, 'file');
    const inp = picker(typeof c.accept === 'string' ? c.accept : '', !!c.multiple, (fs) => ctl.take(fs));
    F.ctl.insertBefore(choose, F.ctl.firstChild); F.ctl.appendChild(inp); F.bindControl(choose);
    scope.listen(choose, 'click', () => inp.click());
    // Files dropped on the field or pasted into it are its own: the panel around it does not hear of them.
    const off = () => F.el.classList.contains('is-disabled');
    const over = (on) => setClass(F.ctl, 'is-drop', on);
    const hasFiles = (e) => !!e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files') && !off();
    scope.listen(F.ctl, 'dragover', (e) => { if (!hasFiles(e)) return; e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'copy'; over(true); });
    scope.listen(F.ctl, 'dragleave', (e) => { if (!e.relatedTarget || !F.ctl.contains(e.relatedTarget)) over(false); });
    scope.listen(F.ctl, 'drop', (e) => {
      over(false);
      if (!hasFiles(e)) return;
      e.preventDefault(); e.stopPropagation();
      const folders = [];
      for (const it of Array.from(e.dataTransfer.items || [])) { const en = it.kind === 'file' && it.webkitGetAsEntry ? it.webkitGetAsEntry() : null; if (en && en.isDirectory) folders.push(it.getAsFile()); }
      const fs = Array.from(e.dataTransfer.files);
      ctl.take(fs, fs.filter((f) => folders.some((d) => d && d.name === f.name)));
    });
    scope.listen(F.ctl, 'paste', (e) => {
      const fs = e.clipboardData ? Array.from(e.clipboardData.files) : [];
      if (!fs.length || off()) return;
      e.preventDefault(); e.stopPropagation(); ctl.take(fs);
    });
    return F.el;
  };

  // The drawing pad: strokes kept as lines, drawn only while the pointer moves; saved as a PNG at twice the pad's
  // size on its background a moment after the last stroke.
  B.draw = (c, scope, env) => {
    const M = scope.M;
    const F = field(scope, c, env, 'wv-fld--draw');
    const ratio = typeof c.ratio === 'string' && /^\d+(\.\d+)?:\d+(\.\d+)?$/.test(c.ratio) ? c.ratio.split(':').map(Number) : [4, 3];
    const pad = h('div', 'wv-pad wv-pad--' + (c.background === 'bg2' ? 'bg2' : 'bg0'));
    pad.style.aspectRatio = ratio[0] + ' / ' + ratio[1];
    const under = h('img', 'wv-pad__under', { alt: '', hidden: true });
    const cv = h('canvas', 'wv-pad__c', { 'aria-label': 'Drawing pad', role: 'img' });
    pad.appendChild(under); pad.appendChild(cv);
    const tools = h('div', 'wv-pad__tools');
    const widths = h('div', 'ds-seg', { role: 'radiogroup', 'aria-label': 'Pen' });
    const wBtns = [[2, 'Thin'], [4, 'Thick']].map(([w, l]) => { const b = h('button', 'ds-seg__item', { type: 'button', role: 'radio', 'aria-checked': w === 2 ? 'true' : 'false' }); b.textContent = l; widths.appendChild(b); return [b, w]; });
    // One tools row: the pens, the colour component's 24 square swatches, then Undo and Clear (labelled, small) at its
    // end; when they do not fit they wrap together to a second line, at its start.
    const cols = h('div', 'wv-swatches', { role: 'radiogroup', 'aria-label': 'Colour' });
    const cBtns = ['t1'].concat(SERIES).map((col) => { const b = h('button', 'wv-sw wv-c-' + col, { type: 'button', role: 'radio', 'aria-label': col, 'aria-checked': col === 't1' ? 'true' : 'false' }); b.appendChild(h('span', 'wv-sw__in')); cols.appendChild(b); return [b, col]; });
    setClass(cBtns[0][0], 'is-on', true);
    const undo = button('Undo', { ic: 'rotate-ccw' }), clear = button('Clear', { ic: 'trash' });
    const acts = h('div', 'wv-pad__acts'); acts.appendChild(undo); acts.appendChild(clear);
    tools.appendChild(widths); tools.appendChild(cols); tools.appendChild(h('span', 'wv-grow')); tools.appendChild(acts);
    F.ctl.appendChild(pad); F.ctl.appendChild(tools); F.bindControl(cv);
    const ctl = captureCtl(scope, c, env, F, 'draw');
    const strokes = [];
    // base: the drawing under the strokes; holds: what its key holds, as the pad knows it; unsaved: its strokes are not in
    // what was sent last; due: to be sent as soon as the drawing under them is read; making: the picture being made.
    let pen = 2, colour = 't1', cur = null, w = 0, hgt = 0, timer = 0, base = '', holds = '', unsaved = false, due = false, making = null;
    const colourOf2 = (col) => getComputedStyle(M.el).getPropertyValue('--' + col).trim() || '#e7e8eb';
    const size = () => {
      const r = pad.getBoundingClientRect();
      if (!r.width) return false;
      if (Math.round(r.width) !== w || Math.round(r.height) !== hgt) { w = Math.round(r.width); hgt = Math.round(r.height); const k = window.devicePixelRatio || 1; cv.width = w * k; cv.height = hgt * k; redraw(); }
      return true;
    };
    const ctx2 = () => { const g = cv.getContext('2d'); const k = cv.width / (w || 1); g.setTransform(k, 0, 0, k, 0, 0); g.lineCap = 'round'; g.lineJoin = 'round'; return g; };
    const seg = (g, s, a, b) => { g.strokeStyle = colourOf2(s.colour); g.lineWidth = s.w; g.beginPath(); g.moveTo(a[0] * w, a[1] * hgt); g.lineTo(b[0] * w, b[1] * hgt); g.stroke(); };
    const redraw = () => { const g = ctx2(); g.clearRect(0, 0, w, hgt); for (const s of strokes) { if (s.pts.length === 1) seg(g, s, s.pts[0], s.pts[0]); for (let i = 1; i < s.pts.length; i++) seg(g, s, s.pts[i - 1], s.pts[i]); } };
    const at = (e) => { const r = cv.getBoundingClientRect(); return [clamp((e.clientX - r.left) / r.width, 0, 1), clamp((e.clientY - r.top) / r.height, 0, 1)]; };
    scope.listen(cv, 'pointerdown', (e) => { if (!size()) return; cv.setPointerCapture(e.pointerId); cur = { w: pen, colour, pts: [at(e)] }; strokes.push(cur); seg(ctx2(), cur, cur.pts[0], cur.pts[0]); clearTimeout(timer); due = false; F.setError(''); F.setStatus(''); ctl.refuse([]); });
    scope.listen(cv, 'pointermove', (e) => { if (!cur) return; const p = at(e); seg(ctx2(), cur, cur.pts[cur.pts.length - 1], p); cur.pts.push(p); });
    const later = () => { unsaved = true; clearTimeout(timer); timer = setTimeout(save, 1200); };
    const end = () => { if (!cur) return; cur = null; later(); };
    scope.listen(cv, 'pointerup', end); scope.listen(cv, 'pointercancel', end);
    const save = () => {
      clearTimeout(timer);
      if (!unsaved || cur) return;
      // Not over a drawing that is still to be read: it would be lost.
      if (base && !under.hidden && !under.complete) { due = true; return; }
      unsaved = false; due = false;
      // All of it was undone.
      if (!strokes.length && !base) { making = null; holds = ''; ctl.wipe(); return; }
      const out = document.createElement('canvas'); out.width = w * 2; out.height = hgt * 2;
      const g = out.getContext('2d'); g.fillStyle = colourOf2(c.background === 'bg2' ? 'bg2' : 'bg0'); g.fillRect(0, 0, out.width, out.height);
      if (base && !under.hidden && under.naturalWidth) g.drawImage(under, 0, 0, out.width, out.height);
      g.setTransform(2, 0, 0, 2, 0, 0); g.lineCap = 'round'; g.lineJoin = 'round';
      for (const s of strokes) for (let i = 0; i < s.pts.length; i++) seg(g, s, s.pts[Math.max(0, i - 1)], s.pts[i]);
      const mine = making = {};
      out.toBlob((b) => {
        if (making !== mine) return; // emptied meanwhile, or a later one is being made
        making = null;
        if (b) ctl.upload(b, 'drawing.png', 'image/png'); else { ctl.refuse([['drawing.png', 'the picture could not be made']]); ctl.missed(); }
      }, 'image/png');
    };
    for (const [b, pw] of wBtns) scope.listen(b, 'click', () => { pen = pw; for (const [x, y] of wBtns) setAttr(x, 'aria-checked', y === pw ? 'true' : 'false'); });
    for (const [b, col] of cBtns) scope.listen(b, 'click', () => { colour = col; for (const [x, y] of cBtns) { setClass(x, 'is-on', y === col); setAttr(x, 'aria-checked', y === col ? 'true' : 'false'); } });
    scope.listen(undo, 'click', () => { if (cur || !strokes.length) return; strokes.pop(); redraw(); later(); });
    scope.listen(clear, 'click', () => { show(''); ctl.wipe(); });
    /** Nothing drawn on it, this file under it. */
    function show(ref) {
      const had = strokes.length;
      clearTimeout(timer);
      strokes.length = 0; cur = null; unsaved = false; due = false; making = null; base = holds = ref || '';
      if (had) redraw();
      const u = base ? fileUrl(M, base) : ''; setHidden(under, !u); if (u) under.src = u; else under.removeAttribute('src');
    }
    // One rule holds the pad and its key together: the pad shows what the key holds. A drawing kept before lies under the
    // strokes; one of its own is its strokes, which can still be undone; another value takes their place.
    const own = new Set();
    for (const t of ['load', 'error']) scope.listen(under, t, () => { if (due) save(); });
    ctl.setPad({
      moving: () => !!cur || unsaved || due || !!making, save, show,
      follow(ref) { if (ref !== holds && !own.has(ref)) { ctl.stopAll(); show(ref); } },
      kept(ref) { own.add(ref); holds = ref; },
    });
    if (typeof ResizeObserver === 'function') { const ro = new ResizeObserver(() => size()); ro.observe(pad); scope.on(() => ro.disconnect()); }
    // The field goes with something on its pad that nobody has yet: sent now, or left with its form.
    scope.on(() => { clearTimeout(timer); if (!ctl.keeps) { making = null; return; } if (cur) { cur = null; unsaved = true; } save(); });
    return F.el;
  };

  /** Why a camera or microphone cannot be used, in the widget's words (4.7). */
  function mediaRefusal(err, what) {
    const W = what === 'camera' ? { cap: 'The camera', acc: 'Camera access', none: 'No camera was found.' } : { cap: 'The microphone', acc: 'Microphone access', none: 'No microphone was found.' };
    const n = err && err.name;
    if (n === 'secure') return W.cap + ' needs a secure connection to Crundi (https).';
    if (n === 'NotAllowedError' || n === 'SecurityError') return W.acc + ' is blocked. Allow it in the browser\'s site settings, then try again.';
    if (n === 'NotFoundError' || n === 'OverconstrainedError' || n === 'NotReadableError') return W.none;
    return W.cap + ' could not start: ' + words(err);
  }
  /** The refusal's alert line (4.7): only "needs a secure connection" offers the picker in its place ("Choose a photo
   *  instead."); blocked and not found say what to do, and the control stays for another try. */
  function refusalLine(err, what, pickWhat, pick) {
    const t = mediaRefusal(err, what);
    if (err && err.name === 'secure') return alertLine('warn', t + ' Choose ' + pickWhat + ' instead.', 'Choose ' + pickWhat, pick);
    return alertLine('warn', t);
  }
  const REFUSAL_OF = { refused: 'NotAllowedError', missing: 'NotFoundError', insecure: 'secure' };
  function getMedia(constraints) {
    if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return Promise.reject({ name: 'secure' });
    return navigator.mediaDevices.getUserMedia(constraints);
  }
  const stopStream = (s) => { if (s) for (const t of s.getTracks()) { try { t.stop(); } catch (e) { /* ended */ } } };

  B.camera = (c, scope, env) => {
    const M = scope.M;
    const video = c.mode === 'video';
    const max = clamp(num(c.maxSeconds) || 60, 1, 60);
    const F = field(scope, c, env, 'wv-fld--camera');
    const stage = h('div', 'wv-cam', { hidden: true });
    const live = h('video', 'wv-cam__v', { muted: true, playsinline: true, autoplay: true });
    live.muted = true;
    const still = h('img', 'wv-cam__still', { alt: 'The photo just taken', hidden: true });
    const clip = h('video', 'wv-cam__still', { controls: true, playsinline: true, hidden: true });
    const foot = h('div', 'wv-cam__foot');
    const shutter = h('button', 'wv-shutter' + (video ? ' wv-shutter--rec' : ''), { type: 'button', 'aria-label': video ? 'Record' : 'Take the photo' });
    shutter.appendChild(h('span', 'wv-shutter__in'));
    const timer = text('span', 'wv-cam__t', ''); timer.hidden = true;
    const cancel = button('Cancel', { variant: 'ghost' });
    const retake = button('Retake', { variant: 'ghost' }); retake.hidden = true;
    const use = button('Use', { variant: 'primary' }); use.hidden = true;
    foot.appendChild(cancel); foot.appendChild(shutter); foot.appendChild(timer); foot.appendChild(retake); foot.appendChild(use);
    // A recorded clip that cannot play says so under the stage, with Retry, as the audio player does.
    const clipFail = h('div', 'wv-cam__fail', { hidden: true });
    const clipOk = () => { if (!clipFail.hidden) { setHidden(clipFail, true); empty(clipFail); } };
    clip.addEventListener('error', () => {
      if (clip.hidden || !clip.getAttribute('src')) return;
      empty(clipFail);
      clipFail.appendChild(alertLine('bad', 'Could not play video.webm: it could not be fetched', 'Retry', () => { clipOk(); clip.load(); }));
      setHidden(clipFail, false);
    });
    stage.appendChild(live); stage.appendChild(still); stage.appendChild(clip); stage.appendChild(foot);
    const start = button(video ? 'Record a video' : 'Take a photo', { ic: video ? 'film' : 'image', sm: false, cls: 'wv-cam__start' });
    const why = h('div', 'wv-cam__why', { hidden: true });
    F.ctl.appendChild(start); F.ctl.appendChild(why); F.ctl.appendChild(stage); F.ctl.appendChild(clipFail); F.bindControl(start);
    const ctl = captureCtl(scope, c, env, F, 'camera');
    const pick = picker(video ? 'video/*' : 'image/*', false, (fs) => ctl.upload(fs[0], fs[0].name, fs[0].type || (video ? 'video/webm' : 'image/jpeg')));
    pick.setAttribute('capture', c.facing === 'front' ? 'user' : 'environment');
    F.ctl.appendChild(pick);
    let stream = null, rec = null, chunks = [], shot = null, tick = 0, t0 = 0, opening = false, shotUrl = '';
    // A picture or a clip shown from memory: its address is let go when it is replaced, used or dropped.
    const showUrl = (b) => { if (shotUrl) URL.revokeObjectURL(shotUrl); shotUrl = b ? URL.createObjectURL(b) : ''; return shotUrl; };
    // Closing stops the camera; a recording cut off by it (Cancel, the page hidden, the widget gone) is dropped, so
    // nothing reopens the stage after it.
    const close = () => {
      stopStream(stream); stream = null; live.srcObject = null; clearTimeout(tick); tick = 0;
      if (rec && rec.state !== 'inactive') { rec.onstop = null; rec.ondataavailable = null; try { rec.stop(); } catch (e) { /* gone */ } }
    };
    const idle = () => { close(); clipOk(); setHidden(stage, true); setHidden(start, false); shot = null; still.removeAttribute('src'); clip.removeAttribute('src'); showUrl(null); };
    const showLive = () => { clipOk(); setHidden(live, false); setHidden(still, true); setHidden(clip, true); setHidden(shutter, false); setHidden(cancel, false); setHidden(retake, true); setHidden(use, true); setHidden(timer, !video); setText(timer, video ? '0:00' : ''); };
    // One camera at a time: a second press while it opens does nothing, and a stream already open is stopped first.
    const open = () => {
      if (opening) return;
      opening = true; start.disabled = true; retake.disabled = true;
      setHidden(why, true); empty(why);
      getMedia({ video: { facingMode: c.facing === 'front' ? 'user' : 'environment' }, audio: video }).then((s) => {
        opening = false; start.disabled = false; retake.disabled = false;
        if (scope.dead) { stopStream(s); return; }
        close();
        stream = s; live.srcObject = s; live.play().catch(() => {});
        setHidden(start, true); setHidden(stage, false); showLive();
      }, (e) => {
        opening = false; start.disabled = false; retake.disabled = false;
        if (scope.dead) return;
        empty(why); why.appendChild(refusalLine(e, 'camera', video ? 'a video' : 'a photo', () => pick.click()));
        setHidden(why, false);
      });
    };
    const secs = () => { const s = Math.floor((Date.now() - t0) / 1000); setText(timer, mmss(s)); if (s >= max) return stopRec(); tick = setTimeout(secs, 1000 - ((Date.now() - t0) % 1000) + 10); };
    const stopRec = () => { clearTimeout(tick); tick = 0; if (rec && rec.state !== 'inactive') rec.stop(); };
    scope.listen(start, 'click', open);
    ctl.media = (st) => { if (!REFUSAL_OF[st]) return; empty(why); why.appendChild(refusalLine({ name: REFUSAL_OF[st] }, 'camera', video ? 'a video' : 'a photo', () => pick.click())); setHidden(why, false); };
    scope.listen(cancel, 'click', idle);
    scope.listen(retake, 'click', () => { shot = null; open(); });
    scope.listen(shutter, 'click', () => {
      if (!stream) return;
      if (!video) {
        const vw = live.videoWidth || 1280, vh = live.videoHeight || 960, k = Math.min(1, 2048 / Math.max(vw, vh));
        const cv = document.createElement('canvas'); cv.width = Math.round(vw * k); cv.height = Math.round(vh * k);
        cv.getContext('2d').drawImage(live, 0, 0, cv.width, cv.height);
        cv.toBlob((b) => { if (!b || scope.dead) return; shot = b; still.src = showUrl(b); close(); setHidden(live, true); setHidden(still, false); setHidden(shutter, true); setHidden(retake, false); setHidden(use, false); }, 'image/jpeg', 0.85);
        return;
      }
      if (rec && rec.state === 'recording') { stopRec(); return; }
      try { rec = new MediaRecorder(stream); } catch (e) { why.appendChild(alertLine('bad', mediaRefusal(e, 'camera'))); setHidden(why, false); return; }
      chunks = [];
      rec.ondataavailable = (ev) => { if (ev.data && ev.data.size) chunks.push(ev.data); };
      rec.onstop = () => { shot = new Blob(chunks, { type: rec.mimeType || 'video/webm' }); clip.src = showUrl(shot); close(); setHidden(live, true); setHidden(clip, false); setHidden(shutter, true); setHidden(timer, true); setHidden(retake, false); setHidden(use, false); setClass(shutter, 'is-on', false); };
      try { rec.start(); } catch (e) { rec.onstop = null; rec = null; empty(why); why.appendChild(alertLine('bad', mediaRefusal(e, 'camera'))); setHidden(why, false); return; }
      t0 = Date.now(); setClass(shutter, 'is-on', true); setAttr(shutter, 'aria-label', 'Stop'); setHidden(cancel, true); secs();
    });
    scope.listen(use, 'click', () => { if (!shot) return; const b = shot; shot = null; idle(); ctl.upload(b, video ? 'video.webm' : 'photo.jpg', b.type || (video ? 'video/webm' : 'image/jpeg')); });
    // The camera runs only while it is open here: leaving the screen closes it.
    scope.listen(document, 'visibilitychange', () => { if (document.visibilityState === 'hidden' && stream) idle(); });
    scope.on(() => { close(); showUrl(null); });
    return F.el;
  };

  B.mic = (c, scope, env) => {
    const max = clamp(num(c.maxSeconds) || 120, 1, 120);
    const F = field(scope, c, env, 'wv-fld--mic');
    const start = button('Record', { ic: 'mic', sm: false, cls: 'wv-mic__start' });
    const recEl = h('div', 'ds-rec wv-rec', { hidden: true });
    recEl.appendChild(h('span', 'ds-rec__dot'));
    const t = text('span', 'ds-rec__t', '0:00'); recEl.appendChild(t);
    const wave = h('span', 'ds-rec__wave'); const bars = [];
    for (let i = 0; i < 5; i++) { const b = h('span', 'ds-rec__bar'); wave.appendChild(b); bars.push(b); }
    recEl.appendChild(wave);
    recEl.appendChild(h('span', 'ds-rec__words'));
    const cancel = button('Cancel', { variant: 'ghost' }), done = button('Done', { variant: 'primary' });
    recEl.appendChild(cancel); recEl.appendChild(done);
    const why = h('div', 'wv-cam__why', { hidden: true });
    F.ctl.appendChild(start); F.ctl.appendChild(why); F.ctl.appendChild(recEl); F.bindControl(start);
    const ctl = captureCtl(scope, c, env, F, 'mic');
    const pick = picker('audio/*', false, (fs) => ctl.upload(fs[0], fs[0].name, fs[0].type || 'audio/webm'));
    F.ctl.appendChild(pick);
    let stream = null, rec = null, chunks = [], tick = 0, t0 = 0, keep = false, ac = null, an = null, buf = null, opening = false;
    const close = () => { clearTimeout(tick); tick = 0; stopStream(stream); stream = null; if (ac) { try { ac.close(); } catch (e) { /* gone */ } ac = null; } setHidden(recEl, true); setHidden(start, false); };
    // While recording only: the timer and the level, every 100 ms.
    const level = () => {
      tick = 0;
      if (!rec || rec.state !== 'recording') return;
      const s = Math.floor((Date.now() - t0) / 1000);
      setText(t, mmss(s));
      if (an) { an.getByteTimeDomainData(buf); let peak = 0; for (let i = 0; i < buf.length; i++) peak = Math.max(peak, Math.abs(buf[i] - 128)); const lv = clamp(peak / 64, 0.12, 1); bars.forEach((b, i) => b.style.setProperty('--ds-lv', String(clamp(lv * (0.6 + 0.4 * Math.abs(Math.sin(i * 1.7 + s))), 0.12, 1)))); }
      if (s >= max) { keep = true; rec.stop(); return; }
      tick = setTimeout(level, 100);
    };
    // One microphone at a time: a press while it opens or records does nothing; one level loop, only while recording.
    scope.listen(start, 'click', () => {
      if (opening || stream) return;
      opening = true; start.disabled = true;
      setHidden(why, true); empty(why);
      getMedia({ audio: true }).then((s) => {
        opening = false; start.disabled = false;
        if (scope.dead || stream) { stopStream(s); return; }
        stream = s;
        try { rec = new MediaRecorder(s, MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? { mimeType: 'audio/webm;codecs=opus' } : undefined); } catch (e) { close(); why.appendChild(alertLine('bad', mediaRefusal(e, 'mic'))); setHidden(why, false); return; }
        try { const AC = window.AudioContext || window.webkitAudioContext; ac = new AC(); an = ac.createAnalyser(); an.fftSize = 256; buf = new Uint8Array(an.fftSize); ac.createMediaStreamSource(s).connect(an); } catch (e) { an = null; }
        chunks = []; keep = false;
        rec.ondataavailable = (ev) => { if (ev.data && ev.data.size) chunks.push(ev.data); };
        rec.onstop = () => { const secs = Math.floor((Date.now() - t0) / 1000); const b = new Blob(chunks, { type: rec.mimeType || 'audio/webm' }); close(); if (keep && b.size) ctl.upload(b, 'recording.webm', b.type, Math.min(secs, max)); };
        // A stream the recorder cannot record: the microphone is let go, and Record works again.
        try { rec.start(); } catch (e) { rec.onstop = null; rec = null; close(); empty(why); why.appendChild(alertLine('bad', mediaRefusal(e, 'mic'))); setHidden(why, false); return; }
        t0 = Date.now();
        setHidden(start, true); setHidden(recEl, false); clearTimeout(tick); level();
      }, (e) => { opening = false; start.disabled = false; if (scope.dead) return; empty(why); why.appendChild(refusalLine(e, 'mic', 'a file', () => pick.click())); setHidden(why, false); });
    });
    ctl.media = (st) => { if (!REFUSAL_OF[st]) return; empty(why); why.appendChild(refusalLine({ name: REFUSAL_OF[st] }, 'mic', 'a file', () => pick.click())); setHidden(why, false); };
    scope.listen(cancel, 'click', () => { keep = false; if (rec && rec.state !== 'inactive') rec.stop(); else close(); });
    scope.listen(done, 'click', () => { keep = true; if (rec && rec.state !== 'inactive') rec.stop(); });
    scope.listen(document, 'visibilitychange', () => { if (document.visibilityState === 'hidden' && rec && rec.state === 'recording') { keep = false; rec.stop(); } });
    scope.on(() => { keep = false; if (rec && rec.state !== 'inactive') { try { rec.stop(); } catch (e) { /* gone */ } } close(); });
    return F.el;
  };

  // ─── Downloads (4.8) ───────────────────────────────────────────────────

  /** The file's name: the widget's own, else its path's, its address's, the table's or the chart's; `none` when there
   *  is nothing to go by (the saved file is then called "download"; the row shows no name). */
  function downloadName(scope, from, name, none = 'download') {
    const ctx = scope.ctx;
    if (name !== undefined) { const n = evalText(name, ctx); if (n) return n; }
    if (!isObj(from)) return none;
    const base = (p) => { const t = String(p || '').split(/[?#]/)[0].split(/[\\/]/).pop(); try { return decodeURIComponent(t); } catch (e) { return t; } };
    if (from.path !== undefined) return base(evalText(from.path, ctx)) || none;
    if (from.url !== undefined) return base(String(evalText(from.url, ctx)).replace(/^[a-z]+:\/\/[^/]*/i, '')) || none;
    if (from.table) return from.table + '.' + (from.as === 'json' ? 'json' : 'csv');
    if (from.chart) return from.chart + '.' + (from.as === 'svg' ? 'svg' : 'png');
    if (from.data) return String(from.data).split('.')[0] + '.json';
    const cap = from.draw || from.file;
    if (cap) { const v = readPath(cap, ctx); const f = toList(v)[0]; if (isObj(f) && f.name) return f.name; }
    return none;
  }
  /** Makes or fetches what a download names and hands it over. A file is the widget's, its uploads' or its project's,
   *  never a web address (that is from.url, which the browser opens itself). -> { ok, error } */
  function startDownload(M, scope, from, name) {
    const ctx = scope.ctx;
    // The row shows the name as it is; the file saved takes the safe form (as Android saves it).
    const nm = safeName(downloadName(scope, from, name));
    const give = (what) => Promise.resolve().then(() => (typeof M.o.download === 'function' ? M.o.download(what, nm) : saveHere(what, nm, M))).then((r) => (r && r.ok === false ? { ok: false, error: words(r) } : { ok: true }), (e) => ({ ok: false, error: words(e) }));
    const blob = (s, type) => { const b = new Blob([s], { type }); return b.size > 20 * MB ? null : b; };
    if (!isObj(from)) return Promise.resolve({ ok: false, error: 'nothing to download' });
    if (from.url !== undefined) {
      const u = evalText(from.url, ctx).trim();
      if (!isSafeLink(u)) return Promise.resolve({ ok: false, error: 'only http and https addresses open' });
      if (typeof M.o.openLink === 'function') M.o.openLink(u); else window.open(u, '_blank', 'noopener');
      return Promise.resolve({ ok: true });
    }
    if (from.path !== undefined) {
      const p = String(evalText(from.path, ctx)).trim();
      if (/^[a-z][a-z0-9+.-]*:|^[\\/]{2}/i.test(p)) return Promise.resolve({ ok: false, error: 'a download names a file of the widget or its project, not a web address' });
      const u = fileUrl(M, p, true);
      return u ? give(u) : Promise.resolve({ ok: false, error: 'this page cannot fetch files' });
    }
    const cap = from.draw || from.file;
    if (cap) { const ref = srcOf(readPath(cap, ctx)); const u = ref ? fileUrl(M, ref, true) : ''; return u ? give(u) : Promise.resolve({ ok: false, error: 'there is nothing saved yet' }); }
    if (from.table) {
      const t = M.tables[from.table];
      if (!t) return Promise.resolve({ ok: false, error: 'no table "' + from.table + '"' });
      const b = blob(tableExport(M, t, from.as === 'json' ? 'json' : 'csv'), from.as === 'json' ? 'application/json' : 'text/csv;charset=utf-8');
      return b ? give(b) : Promise.resolve({ ok: false, error: 'Too large to make here (over 20 MB)' });
    }
    if (from.data !== undefined) {
      const b = blob(JSON.stringify(readPath(from.data, ctx) === undefined ? null : readPath(from.data, ctx), null, 2), 'application/json');
      return b ? give(b) : Promise.resolve({ ok: false, error: 'Too large to make here (over 20 MB)' });
    }
    if (from.chart) {
      const ch = M.charts[from.chart];
      if (!ch) return Promise.resolve({ ok: false, error: 'no chart "' + from.chart + '"' });
      const svgText = ch.svg();
      if (from.as === 'svg') return give(blob(svgText, 'image/svg+xml'));
      return new Promise((res) => {
        const img = new Image();
        img.onload = () => {
          const cv = document.createElement('canvas'); cv.width = img.width * 2; cv.height = img.height * 2;
          const g = cv.getContext('2d'); g.scale(2, 2); g.drawImage(img, 0, 0);
          cv.toBlob((b) => res(b ? give(b) : { ok: false, error: 'the picture could not be made' }), 'image/png');
        };
        img.onerror = () => res({ ok: false, error: 'the picture could not be made' });
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgText);
      });
    }
    return Promise.resolve({ ok: false, error: 'nothing to download' });
  }
  /** An address on this page's own server (a widget's file), never another's: the page's fetch carries its sign-in. */
  function ownAddress(u) {
    try { const x = new URL(u, location.href); return x.origin === location.origin && /^https?:$/.test(x.protocol); } catch (e) { return false; }
  }
  /** No host hook: fetch a file of this page's own server with its session, or save a blob, through <a download>. */
  function saveHere(what, name, M) {
    const go = (b) => { const u = URL.createObjectURL(b); const a = h('a', 'wv-offscreen', { href: u, download: name }); document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 1000); return { ok: true }; };
    if (typeof what !== 'string') return go(what);
    if (!ownAddress(what)) return { ok: false, error: 'only a file of this widget or its project downloads here' };
    const f = typeof M.o.fetch === 'function' ? M.o.fetch : window.fetch.bind(window);
    return f(what).then((r) => {
      if (!r.ok) return r.json().then((j) => ({ ok: false, error: words(j, r.status === 404 ? 'the file is no longer there' : 'it could not be fetched') }), () => ({ ok: false, error: r.status === 404 ? 'the file is no longer there' : 'it could not be fetched' }));
      return r.blob().then(go);
    }, () => ({ ok: false, error: 'the server cannot be reached' }));
  }
  /** A download: a button, or a row (style: row) with a file icon (a globe for a web address), the label, a mono line
   *  "orders.csv · 48 KB" (the name left out when it is the label, the line when nothing is left) and the download
   *  icon at its end, a spinner there while it works. */
  B.download = (c, scope) => {
    const M = scope.M;
    const row = c.style === 'row';
    const web = isObj(c.from) && c.from.url !== undefined;
    const el = h('div', 'wv-dl' + (row ? ' wv-dl--row' : ''));
    const b = row ? h('button', 'wv-li wv-li--click wv-dl__row', { type: 'button' }) : button('', { cls: 'wv-dl__btn' });
    if (row) b.appendChild(icon(web ? 'globe' : 'file', 'wv-li__ic'));
    else { b.appendChild(icon('download')); b.appendChild(spinner()); }
    const words2 = row ? h('span', 'wv-li__words') : b;
    const t = text('span', row ? 'wv-li__t' : 'wv-btn__t'); words2.appendChild(t);
    const sub = row ? text('span', 'wv-li__sub wv-mono') : null;
    let end = null, spin = null;
    if (row) {
      sub.hidden = true; words2.appendChild(sub); b.appendChild(words2);
      end = icon('download', 'wv-dl__end'); b.appendChild(end);
      spin = spinner(); spin.classList.add('wv-dl__spin'); spin.hidden = true; b.appendChild(spin);
    }
    el.appendChild(b);
    const fail = h('div', 'wv-dl__fail', { hidden: true }); el.appendChild(fail);
    let label = '', size = null, shownName = '';
    const paintSub = () => {
      if (!row) return;
      const s2 = [shownName && shownName !== label ? shownName : '', size !== null ? sizeText(size) : ''].filter(Boolean).join(' · ');
      setText(sub, s2); setHidden(sub, !s2); setClass(b, 'wv-li--2', !!s2);
    };
    scope.bind((ctx) => evalText(c.label, ctx), (v) => { label = v; setText(t, v); paintSub(); });
    // A file's size from a HEAD request to this page's own server when it is shown; made files show none until made.
    if (row && isObj(c.from)) {
      scope.bind((ctx) => {
        const nm = downloadName(scope, c.from, c.name, '');
        if (c.from.path !== undefined) { const p = String(evalText(c.from.path, ctx)).trim(); return { nm, u: /^[a-z][a-z0-9+.-]*:|^[\\/]{2}/i.test(p) ? '' : fileUrl(M, p, true) }; }
        if (c.from.draw || c.from.file) { const f = toList(readPath(c.from.draw || c.from.file, ctx))[0]; return { nm, size: isObj(f) && typeof f.size === 'number' ? f.size : null }; }
        return { nm };
      }, (o) => {
        shownName = o.nm; size = typeof o.size === 'number' ? o.size : null; paintSub();
        if (!o.u || !ownAddress(o.u)) return;
        const f = typeof M.o.fetch === 'function' ? M.o.fetch : (typeof fetch === 'function' ? fetch.bind(window) : null);
        if (!f) return;
        const asked = o.u;
        Promise.resolve().then(() => f(asked, { method: 'HEAD' })).then((r) => {
          if (M.dead) return;
          const n = r && r.ok && r.headers ? Number(r.headers.get('content-length')) : NaN;
          if (Number.isFinite(n) && n >= 0) { size = n; paintSub(); }
        }, () => {});
      });
    }
    let done = 0, busyNow = false;
    const busy = (on) => {
      busyNow = on;
      setAttr(b, 'aria-busy', on ? 'true' : null); setAttr(b, 'aria-disabled', on ? 'true' : null);
      if (row) { setHidden(spin, !on); setHidden(end, on); } else setText(t, on ? 'Preparing…' : label);
    };
    const go = () => {
      if (busyNow) return;
      clearTimeout(done); setHidden(fail, true); empty(fail);
      busy(true);
      startDownload(M, scope, c.from, c.name).then((r) => {
        busy(false);
        if (r.ok === false) {
          fail.appendChild(alertLine('bad', 'Could not download ' + downloadName(scope, c.from, c.name) + ': ' + r.error, 'Retry', go));
          setHidden(fail, false); return;
        }
        if (!row) { setText(t, 'Saved'); done = setTimeout(() => setText(t, label), 2000); }
      });
    };
    scope.listen(b, 'click', go);
    scope.on(() => clearTimeout(done));
    if (typeof c.id === 'string') M.previews[c.id] = (st) => {
      if (st === 'busy') busy(true);
      else if (st === 'saved' && !row) setText(t, 'Saved');
      else if (st === 'failed') { empty(fail); fail.appendChild(alertLine('bad', 'Could not download ' + downloadName(scope, c.from, c.name) + ': the file is no longer there', 'Retry', go)); setHidden(fail, false); }
    };
    return el;
  };

  // ─── The chip's face: one line, 24 high, 11.5 text ─────────────────────

  function drawChip(M, root, items) {
    const line = h('span', 'wv-chip');
    const env = Object.assign({}, M.env, { chip: true });
    for (const c of toList(items)) {
      if (!isObj(c)) continue;
      let el = null;
      if (c.type === 'chart') el = spark(M.root, toList(c.series)[0] || {}, 'wv-spark--chip', c);
      else if (c.type === 'progress') {
        el = h('span', 'wv-chipbar'); const f = h('span', 'wv-chipbar__f'); el.appendChild(f);
        bindTone(M.root, f, 'wv-fill', c.tone);
        M.root.bind((ctx) => progressValue(c, ctx).pct, (p) => { f.style.width = p + '%'; });
      } else if (['text', 'icon', 'badge'].includes(c.type)) el = build(c, M.root, env);
      if (el) { decorate(el, c, M.root, env); line.appendChild(el); }
    }
    root.appendChild(line);
  }

  // ─── The style page and the tests: samples mounted from the page itself ───
  // <script type="application/json" data-wv-sample> holding { view, data, store, now, context, chip, chipView }: the
  // next element sibling (a div.wv-host) gets it, drawn with no server (calls answer as a server would, from memory).

  function mountSamples(root) {
    const out = [];
    for (const s of Array.from((root || document).querySelectorAll('script[type="application/json"][data-wv-sample]'))) {
      if (s.__wv) continue;
      s.__wv = true;
      let spec;
      try { spec = JSON.parse(s.textContent); } catch (e) { continue; }
      const host = s.nextElementSibling;
      if (!host) continue;
      const fail = spec.fail === true;
      const delay = typeof spec.delay === 'number' ? spec.delay : 0;
      const m = mount(host, Object.assign({}, spec, {
        call: (op) => new Promise((res) => setTimeout(() => res(fail ? { ok: false, error: 'the server cannot be reached' } : { ok: true }), op === 'store.set' ? delay : 0)),
        upload: () => new Promise((res) => setTimeout(() => res({ ok: true, file: { ref: 'files/sample', name: 'sample', size: 0, mime: 'application/octet-stream', at: spec.now } }), 300)),
        fileUrl: () => '', download: () => ({ ok: true }), toast: () => {},
      }));
      if (spec.preview) for (const [id, st] of Object.entries(spec.preview)) m.preview(id, st);
      // A specimen shows its errors and never takes focus (the page stays where the reader is).
      if (spec.check) for (const id of [].concat(spec.check)) m.check(id, { quiet: true });
      host.__wv = m;
      out.push(m);
    }
    return out;
  }

  // ─── The page's own entry ──────────────────────────────────────────────

  // An older phone app's page bridge has the same name: it is kept as window.CrundiApp, where the pages look first.
  const prior = window.CrundiNative;
  if (prior && typeof prior.mount !== 'function' && !window.CrundiApp) window.CrundiApp = prior;
  window.CrundiNative = {
    version: VERSION,
    mount,
    layoutGraph,
    format: (value, fmt2, now, opts) => format(value, fmt2, Object.assign({ now: typeof now === 'number' ? now : Date.now() }, opts || {})),
    // The reference parts, for the tests and for a host that works out a chip's value or a meta from the same rules.
    readPath, renderTemplate, evalValue, evalText, evalCond, evalLiteral, resolveTone, widthClass, resolveResponsive,
    gridColumns, splitStacked, tableAsList, chartHeight, metricSize, graphNodeSize,
    words: CHECK, sounds: SOUNDS, fileRefusal, niceTicks, xLabelIndexes, niceScale: (lo, hi) => niceTicks(lo, hi, false), safeName, mountSamples,
  };
  const auto = () => { if (document.querySelector('script[data-wv-sample]')) mountSamples(document); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', auto, { once: true }); else auto();
})();
