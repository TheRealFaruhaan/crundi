// Makes scripts/fixtures/port-repairs.json: what the web's own functions give for the cases in which the PC client's
// ported rules differed (docs/build/redesign-8-3-ports.md; the numbers are its table's). Each part is run from the file
// it lives in, in a node vm where it needs a page; nothing is worked out by hand. Read by crundi-core's tests
// (native-v2/crates/core/src: nw_view, nw_chart, nw_layout, nw_format, local_time, sched_words, cru_forms, workers,
// json, plain_text). A zone is a run of its own: the script starts itself again with TZ set.
// From the repository root, after npm ci:
//   node scripts/fixtures/gen-port-repairs.mjs
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
const MIN = 60_000, DAY = 86_400_000;

/** A page's script run with no page; `inner` names of its closure are handed out as window.__in. */
function load(files, inner) {
  const window = { addEventListener() {} };
  const context = vm.createContext({
    window, console, setTimeout, clearTimeout, Promise, Date, Math, JSON, Number, String, Array, Object, isFinite, Uint32Array,
    document: { readyState: 'complete', querySelector: () => null, addEventListener() {}, head: null, createElement() { return {}; } },
  });
  files.forEach((f, i) => {
    let src = read(f);
    if (i === files.length - 1 && inner) {
      const end = src.lastIndexOf('})();');
      src = src.slice(0, end) + `  window.__in = { ${inner} };\n` + src.slice(end);
    }
    vm.runInContext(src, context, { filename: f });
  });
  return window;
}
/** The text of a file from `a` up to `b`. */
function between(src, a, b) {
  const i = src.indexOf(a), j = src.indexOf(b, i + a.length);
  if (i < 0 || j < 0) throw new Error(`not found: ${i < 0 ? a : b}`);
  return src.slice(i, j);
}

// ─── Row 8: a time without an offset, in each zone ───
const ZONES = [['Europe/Berlin', 2026], ['Africa/Cairo', 2026], ['Asia/Beirut', 2026], ['America/New_York', 2026], ['Australia/Lord_Howe', 2026], ['Pacific/Apia', 2011]];
const wall = (ms) => new Date(ms).toISOString().slice(0, 16);

function zoneRun(year) {
  const off = (ms) => -new Date(ms).getTimezoneOffset();
  const from = Date.UTC(year, 0, 1) - 3 * DAY, to = Date.UTC(year + 1, 0, 1) + 3 * DAY;
  const offsets = [[from, off(from)]];
  for (let t = from; t < to; t += 60 * MIN) {
    if (off(t) === off(t + 60 * MIN)) continue;
    let a = t, b = t + 60 * MIN;
    while (b - a > 1) { const m = Math.floor((a + b) / 2); if (off(m) === off(a)) a = m; else b = m; }
    offsets.push([b, off(b)]);
  }
  const CN = load(['app/vendor/crundi-native-widgets.js'], 'toTime, format').__in;
  const sched = load(['app/vendor/crundi-ds.js', 'app/vendor/crundi-schedule.js'], 'past, dateWords').__in;
  const at = new Set([`${year}-01-15T12:00`, `${year}-07-15T12:00`]);
  for (let i = 1; i < offsets.length; i++) {
    const [t, now] = offsets[i], was = offsets[i - 1][1];
    // The wall clock where the hour is skipped or comes twice, from its start to its end.
    const lo = t + Math.min(was, now) * MIN, hi = t + Math.max(was, now) * MIN;
    for (const w of [lo - DAY, lo - 60 * MIN, lo - MIN, lo, lo + MIN, (lo + hi) / 2, hi - MIN, hi, hi + MIN, hi + 60 * MIN, hi + DAY]) at.add(wall(w));
    at.add(wall(lo).slice(0, 10));
    at.add(wall(hi).slice(0, 10));
  }
  const noon = Date.UTC(year, 5, 15, 12);
  const times = [...at].sort().map((s) => ({ at: s, ms: CN.toTime(s), datetime: CN.format(s, 'datetime', { now: noon }) }));
  const once = times.filter((c) => c.at.length > 10).map((c) => {
    const [date, time] = c.at.split('T'), w = { mode: 'once', date, time };
    const pastAt = (now) => { Date.now = () => now; return sched.past(w); };
    Date.now = () => noon;
    return { date, time, words: sched.dateWords(date), past: [c.ms, c.ms + MIN, c.ms + MIN + 1].map((now) => [now, pastAt(now)]) };
  });
  return { zone: process.env.TZ, now: noon, offsets, times, once };
}

if (process.env.GEN_ZONE) {
  process.stdout.write(JSON.stringify(zoneRun(Number(process.env.GEN_ZONE))));
  process.exit(0);
}
const zones = ZONES.map(([zone, year]) => {
  const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], { env: { ...process.env, TZ: zone, GEN_ZONE: String(year) }, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`${zone}: ${r.stderr}`);
  return JSON.parse(r.stdout);
});

// ─── Row 1: what /api/widgets/doc answers, from the server's own handler ───
async function docs() {
  const tmp = mkdtempSync(path.join(tmpdir(), 'crundi-ports-'));
  Object.assign(process.env, { HOME: tmp, USERPROFILE: tmp, CRUNDI_DATA_DIR: path.join(tmp, 'data'), DATA_DIR: path.join(tmp, 'data'), PROJECTS_DIR: path.join(tmp, 'projects'), DOTENV_PATH: path.join(tmp, 'env') });
  mkdirSync(path.join(tmp, 'projects', 'demo'), { recursive: true });
  mkdirSync(path.join(tmp, 'data'), { recursive: true });
  writeFileSync(path.join(tmp, 'env'), '');
  const { createWidgetApi } = await import('../../src/widget-api.js');
  const api = createWidgetApi({ broadcast() {}, claudeUi: { has: () => true, sendMessage: async () => ({ ok: true }) }, baseUrl: () => 'http://127.0.0.1:1', callTool: async () => ({ ok: true }) });
  const out = [];
  for (const file of ['components/table.json', 'components/list.json', 'examples/one-line-status.json']) {
    const { manifest } = JSON.parse(read(`scripts/fixtures/native-widgets/${file}`));
    const id = path.basename(file, '.json');
    const o = await api.handleMcp('widget_open', { alias: 'demo', id, manifest });
    if (o.ok === false) throw new Error(JSON.stringify(o));
    const req = Readable.from([]), res = new PassThrough();
    req.method = 'GET'; req.headers = {};
    let body = null;
    await api.handleHttp(req, res, new URL(`http://x/api/widgets/doc?project=demo&id=${id}`), '/api/widgets/doc', { json: (_r, b) => { body = b; }, readBody: async () => '' });
    if (!body || !body.ok) throw new Error(`${file}: ${JSON.stringify(body)}`);
    // The page an older client shows, and what differs from run to run, are not read here.
    const { html, rev, widget, grant, voice, ...kept } = body;
    out.push({ file, answer: kept });
  }
  rmSync(tmp, { recursive: true, force: true });
  return out;
}

// ─── Rows 3, 4 and 11: the renderer's own scale and a row child's classes ───
const NW = load(['app/vendor/crundi-native-widgets.js'], 'niceTicks, decorate').__in;
const ticks = [
  // Row 4: a tick exactly between two at 12 digits.
  [100000000001, 100000000012], [-100000000012, -100000000001], [1798055187251, 1798055187256],
  // Row 3: ranges too small for 10^n worked out as 1 over 10^-n.
  [0, 1e-310], [-1e-309, 2e-309], [0, 3e-308], [1e-308, 1.1e-308],
].map(([lo, hi]) => ({ lo, hi, expect: NW.niceTicks(lo, hi, false) }));
const rowWidths = [{}, { width: null }, { width: 'auto' }, { width: 'fill' }, { width: '3fr' }, { width: 'wide' }, { width: 300 }, { width: { narrow: 'auto', wide: 320 } }, { width: { wide: null, medium: 'auto' } }, { width: { narrow: null, medium: 200, wide: 'fill' } }].map((props) => {
  const names = [];
  const el = { classList: { add: (c) => names.push(c) }, style: { setProperty: (k, v) => names.push(`${k}: ${v}`) }, setAttribute() {}, hasAttribute: () => true };
  NW.decorate(el, props, null, { inRow: true });
  return { props, classes: names };
});

// ─── Rows 9 and 10: Cru's form and its docked width, as the page's script finds them ───
function cru() {
  const src = read('src/webapp-html.js');
  const head = between(src, 'const CRU_W =', 'function cruFrameEl'), most = between(src, 'const most = () => {', "sp.addEventListener('pointerdown'");
  const DS = load(['app/vendor/crundi-ds.js']).CrundiDS;
  const drag = /w = (Math\.max\(CRU_W\.min, Math\.min\(top, Math\.round\()w0 \+ x0 - ev\.clientX\)\)\)/.exec(src);
  if (!drag) throw new Error('the drag of the splitter reads otherwise');
  const make = new Function('window', 'document', 'localStorage', 'isPhone', 'pcLockOn', 'brd', 'CrundiDS', `${head}\n${most}\nreturn { width: cruWidth(), form: cruFormNow(), drag: [100, 380, 472, 500, 900].map((w0) => { const top = most(), x0 = 0; return [w0, ${drag[1]}w0)))]; }) };`);
  const one = (width, stored, drawer, { rail = 56, dock = true, phone = false } = {}) => {
    const rect = (w) => ({ getBoundingClientRect: () => ({ width: w }) });
    const r = make({ innerWidth: width }, { getElementById: (id) => (id === 'sidebar' ? rect(rail) : id === 'brd' ? rect(drawer || 0) : null) },
      { getItem: (k) => (k === 'crundi_cru_dock' ? (dock ? '1' : '0') : stored === null ? null : String(stored)) }, () => phone, () => false, { isOpen: () => drawer !== null, width: () => drawer || 480 }, DS);
    return { in: { width, stored, drawer, rail, dock, phone }, out: { form: r.form.form, why: r.form.why, width: r.width, drag: r.drag } };
  };
  return [
    one(1440, null, null), one(1440, 560, null), one(1440, 560, 480), one(1440, 472, 480), one(1440, 473, 480), one(1000, 560, null), one(1000, 518, null), one(1000, 519, null),
    one(1440, 600, null), one(1440, 900, 480), one(1440, 319, null), one(1440, 320, null), one(1440, 0, null), one(1440, 560.9, null), one(1440, 'wide', null), one(700, 400, null),
    one(1600, 560, 640), one(1600, 420, 600), one(1200, 320, 400), one(1440, 420, null, { dock: false }), one(390, 420, null, { phone: true, rail: 0 }), one(1000, 560, null, { rail: 0 }),
  ];
}

// ─── Row 12: a cleanup's names over the reports ───
function copyNames() {
  const src = read('app/vendor/crundi-workers.js');
  const set = between(src, 'function setStorage(id, s) {', 'function firstId()'), name = between(src, 'var name = function (id) {', 'var rows = [], shown');
  const inner = load(['app/vendor/crundi-ds.js', 'app/vendor/crundi-workers.js']).CrundiWorkers._;
  const cap = /function cap\(\w+\) \{[^\n]*\}/.exec(src);
  if (!inner.copyName || !cap) throw new Error('copyName or cap is not to be had');
  const run = new Function('copyName', 'reports', 'ids', `${cap[0]}\nvar st = { names: {}, storage: {} };\n${set}\nreports.forEach(function (r) { setStorage('w', { report: r }); });\nvar rep = reports[reports.length - 1];\n${name}\nreturn ids.map(name);`);
  const clone = { id: 'clone:crundi', kind: 'clone', project: 'crundi', folder: 'crundi' }, jobs = { id: 'jobs:crundi', kind: 'jobs', project: 'crundi', folder: '' };
  const chat = { id: 'chat:a1f3c2d4', kind: 'chat', chat: 'a1f3c2d4e5b6a7c8', title: 'Fix the login form', folder: 'crundi-a1f3' }, bare = { id: 'chat:b2', kind: 'chat', chat: 'b2c3d4e5f6a7b8c9' };
  const temp = { id: 'temp:pieces', what: 'bundles and tars of pulls and uploads' };
  const ids = ['clone:crundi', 'jobs:crundi', 'chat:a1f3c2d4', 'chat:b2', 'temp:pieces', 'temp:old-logs', 'chat:never', 'clone:never', 'what'];
  const cases = [
    ['all there', [{ copies: [clone, jobs, chat, bare], temp: [temp] }]],
    ['removed one by one', [{ copies: [clone, jobs, chat, bare], temp: [temp] }, { copies: [clone, bare], temp: [] }, { copies: [], temp: [] }]],
    ['renamed: the newest name', [{ copies: [chat], temp: [] }, { copies: [{ ...chat, title: 'The login form' }], temp: [] }, { copies: [], temp: [] }]],
    ['none yet', [null]],
    ['a report lost on the way', [{ copies: [clone], temp: [temp] }, null]],
  ];
  return cases.map(([name2, reports]) => ({ name: name2, reports, ids, expect: run(inner.copyName, reports, ids) }));
}

// ─── Half an emoji in an answer: JSON.parse, each text then made well formed ───
const well = (v) => (typeof v === 'string' ? v.toWellFormed() : Array.isArray(v) ? v.map(well) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k.toWellFormed(), well(x)])) : v);
const jsonTexts = [
  '{"a":"cut \\ud83d"}', '{"a":"\\ude00 cut"}', '{"a":"\\ud83d\\ude00"}', '{"a":"\\uD83D\\uDE00 \\uD83D"}', '["\\ud83d\\ud83d\\ude00"]', '["\\ude00\\ud83d"]', '["\\ud83d\\\\ude00"]',
  '["\\\\ud83d"]', '["\\\\\\ud83d"]', '["\\\\\\\\ud83d"]', '["\\"\\ud83d\\""]', '["\\ud83d\\n","\\ud83dx","\\ud83d\\u0041","x"]', '{"\\ud83d":1,"n":[1.5,null,true]}', '["\\ud7ff\\ue000\\ufffd"]', '["\\udbff\\udfff\\udbff"]',
  '["é ދިވެހި 😀 \\ud83d"]', '"\\ud800"', '{"a":"plain","b":{"c":[]}}',
].map((text) => ({ text, expect: well(JSON.parse(text)) }));

// ─── Deep marks: the web's plain, as deep as the client goes ───
function deep() {
  const window = load(['app/vendor/crundi-inbox.js']);
  const plain = window.CrundiInbox.plain;
  const links = (n) => '['.repeat(n) + '*a* `b`' + '](u)'.repeat(n);
  return [1, 2, 63].map((n) => ({ depth: n, markdown: links(n), text: plain(links(n)) }));
}

const out = {
  _note: 'What the web gives where the PC client\'s ported rules differed from it (docs/build/redesign-8-3-ports.md): made by scripts/fixtures/gen-port-repairs.mjs from the web\'s own functions, never by hand; run it again. docs: /api/widgets/doc for the files named (its page, revision, card, grant and voice left out). ticks: niceTicks(lo, hi, false), of ticks exactly between two at 12 digits and of ranges close to the smallest number (kept here and not in chart-ticks.json, of which Android has a copy). rowWidths: a row child\'s width as decorate\'s classes (n, m and w: narrow, medium, wide). zones: offsets are [from, minutes east of UTC], ms since 1970; times: toTime and format datetime at `now`; once: a schedule\'s date in words at `now`, and past at each [now, past]. cru: the docked width stored, the drawer\'s width (null: closed), and the form, why and width of the page, with drag [asked, given] of its splitter. copyNames: the names a cleanup\'s rows have after the reports, in order. json: a text and what it is with every lone surrogate U+FFFD. deep: CrundiInbox.plain.',
  docs: await docs(),
  ticks,
  rowWidths,
  zones,
  cru: cru(),
  copyNames: copyNames(),
  json: jsonTexts,
  deep: deep(),
};
// A line a case, so a change can be read.
const lines = Object.entries(out).map(([k, v]) => ` ${JSON.stringify(k)}: ` + (k === 'zones'
  ? `[\n${v.map((z) => `  { "zone": ${JSON.stringify(z.zone)}, "now": ${z.now}, "offsets": ${JSON.stringify(z.offsets)},\n   "times": [\n${z.times.map((c) => '    ' + JSON.stringify(c)).join(',\n')}\n   ],\n   "once": [\n${z.once.map((c) => '    ' + JSON.stringify(c)).join(',\n')}\n   ] }`).join(',\n')}\n ]`
  : Array.isArray(v) ? `[\n${v.map((c) => '  ' + JSON.stringify(c)).join(',\n')}\n ]` : JSON.stringify(v)));
const text = `{\n${lines.join(',\n')}\n}\n`;
JSON.parse(text);
writeFileSync(path.join(HERE, 'port-repairs.json'), text);
console.log(`port-repairs.json: ${Object.entries(out).filter(([, v]) => Array.isArray(v)).map(([k, v]) => `${k} ${v.length}`).join(', ')}`);
process.exit(0);
