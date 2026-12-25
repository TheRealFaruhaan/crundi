#!/usr/bin/env node
/**
 * Native widgets, the server's part (docs/build/redesign-6.md 4.9, 7.1): the schema against the design
 * system's component list, the lint against every case of scripts/fixtures/native-widgets/lint.json, the
 * reference behaviour against formats.json, bind.json, layout.json and graph-layout.json (the files the
 * web and Android renderers are held to), every component sample and worked example linting clean, the
 * write actions' plans, and the page an older client shows.
 *
 * Windows-safe: every file read is normalised \r\n -> \n; HOME and USERPROFILE point at a temp folder;
 * nothing needs bubblewrap or a browser.
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdtempSync, rmSync, mkdirSync, writeFileSync, existsSync, symlinkSync, statSync, chmodSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { Readable, PassThrough } from 'node:stream';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'crundi-native-'));
process.env.HOME = tmp;
process.env.USERPROFILE = tmp;
process.env.CRUNDI_DATA_DIR = join(tmp, 'data');
// The server's part runs against a temp data folder and a temp project "demo" (found in PROJECTS_DIR).
process.env.DATA_DIR = join(tmp, 'data');
process.env.PROJECTS_DIR = join(tmp, 'projects');
process.env.DOTENV_PATH = join(tmp, 'env');
mkdirSync(join(tmp, 'projects', 'demo'), { recursive: true });
mkdirSync(process.env.DATA_DIR, { recursive: true });
writeFileSync(process.env.DOTENV_PATH, '');

const read = (p) => readFileSync(join(root, p), 'utf8').replace(/\r\n/g, '\n');
const readJson = (p) => JSON.parse(read(p));
const FX = 'scripts/fixtures/native-widgets';

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (err) { failed++; console.log('  FAIL ' + name + '\n       ' + String(err && err.stack || err).split('\n').slice(0, 6).join('\n       ')); }
}

const N = await import('../src/widget-native.js');
// Native widgets are on as shipped (NATIVE_WIDGETS, since 6b's hook round): these tests run with the switch as it
// ships. scripts/test-widgets-native-off.mjs holds the server to before 6b with it off, and to the same answers plus
// named additions with it on.
assert.equal(N.NATIVE_WIDGETS, true, 'native widgets are on as shipped');
const schema = readJson('src/widget-runtime/native-schema.json');
let iconNames = [];
try {
  const { getWebappHtml } = await import('../src/webapp-html.js');
  const { iconPathsFromPage } = await import('../src/style-page.js');
  iconNames = Object.keys(iconPathsFromPage(getWebappHtml('test', '0.0.0')));
} catch (err) { console.log('  (could not read the icon set: ' + err.message + ')'); }

console.log('native widgets: schema');

await test('the schema file is the one the module reads', () => {
  assert.deepEqual(N.NATIVE_SCHEMA, schema);
  assert.equal(schema.version, 1);
  assert.deepEqual(schema.widthClasses, { narrow: 0, medium: 480, wide: 900 });
  assert.deepEqual(schema.gaps, [0, 4, 8, 12, 16, 20, 24, 32]);
});

await test('the schema names every component of the design system and nothing else', () => {
  const ds = read('docs/design-system.md');
  const start = ds.indexOf('#### Native widgets: the components');
  assert.ok(start > 0, 'the design system has "Native widgets: the components"');
  const end = ds.indexOf('\n## ', start);
  const section = ds.slice(start, end);
  const names = new Set();
  // The first column of every table row: | `name` | … (and | `name` (column) | …).
  for (const m of section.matchAll(/^\| `([a-z]+)`[^|]*\|/gm)) names.add(m[1]);
  // The diagrams' bullets (- `svg`: …), the charts (one component, `chart`, of several kinds) and downloads.
  for (const m of section.matchAll(/^- `([a-z]+)`:/gm)) names.add(m[1]);
  if (/\*\*Charts\.\*\*/.test(section)) names.add('chart');
  if (/\*\*Downloads\.\*\*[^\n]*`download`/.test(section)) names.add('download');
  const inSchema = new Set(Object.keys(schema.components));
  const missing = [...names].filter(n => !inSchema.has(n));
  const extra = [...inSchema].filter(n => !names.has(n));
  assert.deepEqual(missing, [], 'in the design system, not the schema');
  assert.deepEqual(extra, [], 'in the schema, not the design system');
});

await test('every component has a kind, a doc and known field types', () => {
  const kinds = new Set(['layout', 'content', 'chart', 'diagram', 'input']);
  const types = new Set(['text', 'value', 'path', 'field', 'bind', 'id', 'string', 'number', 'boolean', 'enum', 'format', 'icon', 'color', 'regex', 'svg',
    'cond', 'tone', 'action', 'downloadFrom', 'object', 'array', 'map', 'component', 'components', 'any', 'src', 'literal']);
  const walk = (spec, at) => {
    if (spec.oneOf) { spec.oneOf.forEach((s, i) => walk(s, `${at}|${i}`)); return; }
    assert.ok(types.has(spec.type), `${at}: type ${spec.type}`);
    if (spec.type === 'enum') assert.ok(Array.isArray(spec.values) && spec.values.length, `${at}: enum values`);
    if (spec.type === 'object') for (const [k, f] of Object.entries(spec.fields)) walk(f, `${at}.${k}`);
    if (spec.type === 'array' || spec.type === 'map') walk(spec.of, `${at}[]`);
  };
  for (const [name, c] of Object.entries(schema.components)) {
    assert.ok(kinds.has(c.kind), `${name}: kind`);
    assert.ok(c.doc, `${name}: doc`);
    for (const [k, f] of Object.entries(c.fields)) walk(f, `${name}.${k}`);
  }
  for (const [k, f] of Object.entries(schema.common)) walk(f, `common.${k}`);
  for (const [name, a] of Object.entries(schema.actions)) for (const [k, f] of Object.entries(a.fields)) walk(f, `actions.${name}.${k}`);
});

await test('the chip, sound and trigger lists are the spec\'s', () => {
  assert.deepEqual(schema.chipTypes, ['text', 'icon', 'badge', 'chart', 'progress']);
  assert.deepEqual(schema.sounds, ['chime', 'success', 'warning', 'error', 'tick']);
  assert.deepEqual(schema.triggerActions, ['sound', 'speak']);
  assert.equal(schema.limits.soundSeconds, 10);
  assert.deepEqual(Object.keys(schema.manifestActions), ['command', 'tool', 'prompt', 'event', 'sqlite', 'file']);
});

console.log('native widgets: lint');

await test('every case of lint.json', () => {
  const L = readJson(`${FX}/lint.json`);
  assert.ok(L.cases.length >= 100, 'a case per rule');
  for (const c of L.cases) {
    const r = N.lintNative(c.manifest, { icons: L.icons, hasHtml: !!c.hasHtml });
    const where = `${c.rule}: ${c.name}`;
    assert.equal(r.ok, c.ok, where + ': ok');
    assert.equal(r.native, c.native, where + ': native');
    assert.deepEqual(r.errors.map(N.problemText), c.errors, where + ': errors');
    assert.deepEqual(r.warnings.map(N.problemText), c.warnings, where + ': warnings');
    if (r.ok && r.native) assert.ok(r.view && r.view.type, where + ': a view');
    if (!r.ok) assert.equal(r.view, null, where + ': no view when it fails');
  }
  // A failing case for every rule, and a clean one for every rule that has a clean form.
  const rules = ['format', 'type', 'field', 'path', 'cond', 'tone', 'input', 'id', 'form', 'action', 'sound', 'src', 'svg', 'graph', 'chart', 'chip', 'limit', 'primary', 'write'];
  for (const rule of rules) {
    assert.ok(L.cases.some(c => c.rule === rule && (!c.ok || c.warnings.length)), `a refused or warned case of ${rule}`);
    if (!['type', 'limit', 'primary'].includes(rule)) assert.ok(L.cases.some(c => c.rule === rule && c.ok && !c.warnings.length), `a clean case of ${rule}`);
  }
});

await test('the spec\'s own words for a bad option and an unknown component', () => {
  const r = N.lintNative({ title: 'x', view: { type: 'stack', children: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }, { type: 'grid', columns: 7, children: [] }] } });
  assert.equal(N.problemText(r.errors[0]), 'view.children[2].columns: 7 is more than 6 (1 to 6, or { narrow, medium, wide })');
  const u = N.lintNative({ title: 'x', view: { type: 'map' } });
  assert.match(N.problemText(u.errors[0]), /^view\.type: "map" is not a native component\. Native components: stack, row, .*\. Set "complex": true to build this widget in HTML instead\.$/);
});

await test('the view comes back normalised: slots and actions as lists, a card\'s children as its body', () => {
  const r = N.lintNative({ title: 'x', view: { type: 'card', children: { type: 'text', text: 'a' }, clickable: true, action: { kind: 'copy', text: 'x' } } });
  assert.ok(r.ok, JSON.stringify(r.errors));
  assert.deepEqual(r.view, { type: 'card', body: [{ type: 'text', text: 'a' }], clickable: true, action: [{ kind: 'copy', text: 'x' }] });
  const w = N.lintNative({ title: 'x', sources: { s: { kind: 'push' } }, view: { type: 'text', text: 'x' }, when: [{ if: 's.bad', do: { kind: 'sound', sound: 'error' } }] });
  assert.deepEqual(w.when, [{ if: 's.bad', do: [{ kind: 'sound', sound: 'error' }] }]);
});

await test('complex widgets: untouched, and a widget of today is complex', () => {
  assert.equal(N.isNative({ title: 'x', slot: 'cell', sources: {} }), false);
  assert.equal(N.isNative({ title: 'x', complex: true, view: { type: 'text', text: 'a' } }), false);
  assert.equal(N.isNative({ title: 'x', view: { type: 'text', text: 'a' } }), true);
  assert.equal(N.isNative({}), false);
  const r = N.lintNative({ title: 'Pomodoro', slot: 'chip', sources: { s: { kind: 'file', path: './state.json' } }, chip: { source: 's', path: 'left', label: 'Focus' } });
  assert.deepEqual(r, { ok: true, native: false, errors: [], warnings: [], view: null, chipView: null });
});

console.log('native widgets: samples');

await test('every component has a sample, and every sample and example lints clean with the real icon set', () => {
  assert.ok(iconNames.length > 50, 'the icon set was read');
  const comps = readdirSync(join(root, FX, 'components')).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5)).sort();
  assert.deepEqual(comps, Object.keys(schema.components).sort());
  const types = (v, out = new Set()) => {
    if (Array.isArray(v)) v.forEach(x => types(x, out));
    else if (v && typeof v === 'object') { if (typeof v.type === 'string' && schema.components[v.type]) out.add(v.type); Object.values(v).forEach(x => types(x, out)); }
    return out;
  };
  for (const name of comps) {
    const s = readJson(`${FX}/components/${name}.json`);
    assert.equal(s.component, name);
    assert.ok(s.now && s.manifest && s.manifest.view, `${name}: now, manifest, view`);
    assert.ok(types(s.manifest.view).has(name), `${name}: the sample draws a ${name}`);
    const r = N.lintNative(s.manifest, { icons: iconNames });
    assert.deepEqual([...r.errors, ...r.warnings].map(N.problemText), [], `${name}: lints clean`);
  }
  const ex = readdirSync(join(root, FX, 'examples')).filter(f => f.endsWith('.json')).sort();
  assert.deepEqual(ex, ['dashboard-sidebar.json', 'one-line-status.json', 'release-builds.json', 'task-progress.json']);
  for (const f of ex) {
    const s = readJson(`${FX}/examples/${f}`);
    const r = N.lintNative(s.manifest, { icons: iconNames });
    assert.deepEqual([...r.errors, ...r.warnings].map(N.problemText), [], `${f}: lints clean`);
  }
  assert.ok(readJson(`${FX}/examples/one-line-status.json`).manifest.chip.view, 'the one-line status has a chip face');
});

console.log('native widgets: the reference every client matches');

await test('formats.json', () => {
  const F = readJson(`${FX}/formats.json`);
  const now = Date.parse(F.now);
  assert.ok(F.cases.length > 100);
  for (const c of F.cases) {
    const got = N.format(c.value, c.format, { now, utc: true });
    assert.equal(got, c.expect, `${c.format}(${JSON.stringify(c.value)})`);
  }
  for (const f of schema.formats) assert.ok(F.cases.some(c => c.format === f), `a case of ${f}`);
});

await test('bind.json', () => {
  const B = readJson(`${FX}/bind.json`);
  const ctx = { ...B.context, now: Date.parse(B.now), utc: true };
  for (const c of B.paths) {
    const got = N.readPath(c.path, ctx);
    if (c.missing) assert.equal(got, undefined, c.path); else assert.deepEqual(got, c.expect, c.path);
  }
  for (const c of B.templates) assert.equal(N.renderTemplate(c.template, ctx), c.expect, c.template);
  for (const c of B.values) assert.deepEqual(c.asText ? N.evalText(c.value, ctx) : (N.evalValue(c.value, ctx) ?? null), c.expect, JSON.stringify(c.value));
  for (const c of B.conds) assert.equal(N.evalCond(c.cond, ctx), c.expect, JSON.stringify(c.cond));
  for (const c of B.tones) assert.equal(N.resolveTone(c.tone, ctx), c.expect, JSON.stringify(c.tone));
  for (const c of B.literals) assert.deepEqual(N.evalLiteral(c.literal, ctx), c.expect, JSON.stringify(c.literal));
  assert.ok(B.payloadTexts.length >= 3);
  for (const c of B.payloadTexts) assert.equal(N.evalPayloadText(c.text, ctx), c.expect, c.text);
});

await test('layout.json', () => {
  const L = readJson(`${FX}/layout.json`);
  for (const c of L.widthClass) assert.equal(N.widthClass(c.width), c.expect, String(c.width));
  for (const c of L.resolve) assert.deepEqual(N.resolveResponsive(c.value, c.class), c.expect, JSON.stringify(c));
  for (const c of L.gridColumns) { const { width, expect, ...o } = c; assert.equal(N.gridColumns(width, o), expect, JSON.stringify(c)); }
  for (const c of L.splitStacked) assert.equal(N.splitStacked(c.width, c.stackBelow), c.expect, JSON.stringify(c));
  for (const c of L.tableAsList) assert.equal(N.tableAsList(c.width, c.columnsShown, c.narrowAs), c.expect, JSON.stringify(c));
  for (const c of L.chartHeight) assert.equal(N.chartHeight(c.width, c.height), c.expect, JSON.stringify(c));
  for (const c of L.metricSize) assert.equal(N.metricSize(c.size, { width: c.width, inGrid: c.inGrid }), c.expect, JSON.stringify(c));
});

await test('graph-layout.json (D6)', () => {
  const G = readJson(`${FX}/graph-layout.json`);
  assert.ok(G.graphs.length >= 8);
  for (const g of G.graphs) assert.deepEqual(N.layoutGraph(g.nodes, g.edges, g.direction), g.expect, g.name);
  // Nodes never overlap, and every point is a whole or half pixel.
  for (const g of G.graphs) {
    const ns = g.expect.nodes;
    for (let i = 0; i < ns.length; i++) for (let j = i + 1; j < ns.length; j++) {
      const a = ns[i], b = ns[j];
      assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${g.name}: ${a.id} and ${b.id} overlap`);
    }
    for (const e of g.expect.edges) for (const [x, y] of e.points) assert.ok(Number.isInteger(x * 2) && Number.isInteger(y * 2));
  }
});

console.log('native widgets: write actions and the older client');

await test('sqlite: parameters are bound, never pasted; a select or two statements are refused', () => {
  const spec = { kind: 'sqlite', path: './notes.db', sql: 'insert into notes (text, at) values (:text, :at)' };
  const p = N.writeActionPlan(spec, { text: "it's \"; drop table notes; --", at: 5, extra: 'ignored' });
  assert.equal(p.ok, true);
  assert.equal(p.sql, spec.sql, 'the SQL is the manifest\'s, unchanged');
  assert.deepEqual(p.params, { text: "it's \"; drop table notes; --", at: 5 });
  assert.deepEqual(N.writeActionPlan(spec, {}).params, { text: null, at: null });
  assert.deepEqual(N.writeActionPlan(spec, { text: { a: 1 }, at: true }).params, { text: '{"a":1}', at: 1 });
  assert.equal(N.writeActionPlan({ ...spec, sql: 'select * from notes' }).ok, false);
  assert.equal(N.writeActionPlan({ ...spec, sql: 'insert into a values (:x); delete from a' }).ok, false);
  assert.equal(N.writeActionPlan({ ...spec, sql: "insert into a (t) values ('x;y'); " }).ok, true, 'a trailing ; and one inside quotes are fine');
  assert.equal(N.writeActionPlan({ ...spec, path: '/etc/x.db' }).ok, false);
  assert.equal(N.writeActionPlan({ ...spec, path: 'C:\\data\\x.db' }).ok, false, 'a Windows absolute path too');
  assert.equal(N.writeActionPlan({ ...spec, path: '..\\x.db' }).ok, false, 'a Windows .. too');
  assert.equal(N.writeActionPlan(spec, { text: 'x'.repeat(70000) }).ok, false, '64 KB a write');
});

await test('file: a line, a JSON object, or one key, each bounded', () => {
  const line = N.writeActionPlan({ kind: 'file', path: './log.txt', write: 'append-line', line: 'Note: {{text}} ({{who.name}})' }, { text: 'two\nlines', who: { name: 'Ada' } });
  assert.deepEqual(line, { ok: true, kind: 'file', path: './log.txt', write: 'append-line', text: 'Note: two lines (Ada)\n' });
  const bare = N.writeActionPlan({ kind: 'file', path: './log.txt', write: 'append-line' }, { line: 'hello' });
  assert.equal(bare.text, 'hello\n');
  const json = N.writeActionPlan({ kind: 'file', path: './log.jsonl', write: 'append-json' }, { a: 1, b: 'x' });
  assert.equal(json.text, '{"a":1,"b":"x"}\n');
  const set = N.writeActionPlan({ kind: 'file', path: './cfg.json', write: 'set-json', key: 'hosts.{{id}}' }, { id: 'web-1', value: { on: true } });
  assert.deepEqual(set, { ok: true, kind: 'file', path: './cfg.json', write: 'set-json', key: 'hosts.web-1', value: { on: true } });
  assert.equal(N.writeActionPlan({ kind: 'file', path: './cfg.json', write: 'set-json' }, {}).ok, false);
  assert.equal(N.writeActionPlan({ kind: 'file', path: './a', write: 'append-line' }, { line: 'x'.repeat(70000) }).ok, false);
  assert.equal(N.writeActionPlan({ kind: 'command', run: 'ls' }).ok, false, 'not a write kind');
});

await test('the page an older client shows says it needs a newer Crundi, as plain markup', () => {
  const body = N.fallbackHtml();
  assert.match(body, /This widget needs a newer Crundi/);
  assert.match(body, /Update the app, or reload this page if Crundi was just updated\./);
  assert.match(body, /class="c-empty"/);
  assert.match(body, /data-chip/);
  assert.doesNotMatch(body, /<script|on[a-z]+=/i);
  const chip = N.fallbackHtml({ chip: true });
  assert.match(chip, /data-chip/);
  assert.match(chip, /Update Crundi/);
  assert.doesNotMatch(chip, /needs a newer/);
});

await test('GUIDE-native.md: native first, and its component list made from the schema', () => {
  const g = read('src/widget-runtime/GUIDE-native.md');
  assert.match(g, /\*\*Build native widgets first\.\*\*/);
  assert.equal(g.split('{{COMPONENTS}}').length, 2, 'one {{COMPONENTS}}');
  const list = N.componentsGuide();
  for (const name of Object.keys(schema.components)) assert.ok(list.includes('- `' + name + '`: '), `${name} in the list`);
  for (const k of Object.keys(schema.actions)) assert.ok(g.includes('`' + k + '`'), `the action ${k} in the guide`);
  for (const f of schema.formats) assert.ok(g.includes('`' + f + '`'), `the format ${f} in the guide`);
  assert.doesNotMatch(g + list, /[\u{1F300}-\u{1FAFF}]/u, 'no emoji');
});

await test('the svg lint: a comment between tags is fine; "<!--" inside a value cannot hide markup (F152)', () => {
  const lint = (svg) => N.lintNative({ title: 'x', sources: {}, view: { type: 'svg', alt: 'A drawing', svg } }).errors.map((e) => e.message);
  assert.deepEqual(lint('<svg viewBox="0 0 10 10"><!-- a note --><rect width="4" height="4" fill="bg2"/></svg>'), []);
  const hidden = lint('<svg viewBox="0 0 10 10"><text x="<!--">--></text><script>alert(1)</script><text x="-->"/></svg>');
  assert.ok(hidden.some((m) => /<script> is not allowed/.test(m)), JSON.stringify(hidden));
  assert.ok(hidden.some((m) => /may not hold < or >/.test(m)));
});

await test('the lint reads no files and changes nothing it is given', () => {
  const m = readJson(`${FX}/examples/dashboard-sidebar.json`).manifest;
  const before = JSON.stringify(m);
  N.lintNative(m, { icons: iconNames });
  assert.equal(JSON.stringify(m), before);
});

// ─── The server's part (2.2, 4.5, 4.7, 4.8, 4.10, 4.17; widgets-native) ───

console.log('native widgets: the server');

const store = await import('../src/widget-store.js');
const { createWidgetApi, byteRange, rfc5987 } = await import('../src/widget-api.js');
const { buildDoc, buildHarnessPage } = await import('../src/widget-doc.js');
const A = 'demo';
const proj = join(tmp, 'projects', 'demo');
const told = [];
const sent = [];
const claudeUi = { has: () => true, sendMessage: async (chat, text) => { sent.push({ chat, text }); return { ok: true }; } };
const api = createWidgetApi({ broadcast: (e, d) => told.push(d), claudeUi, baseUrl: () => 'http://127.0.0.1:1', callTool: async () => ({ ok: true }) });

/** A request through handleHttp: GET with a query, or POST with a JSON body. -> { status, body, headers, data } */
async function http(method, path, { query = {}, body = null, headers = {} } = {}) {
  const raw = body === null ? '' : (typeof body === 'string' ? body : JSON.stringify(body));
  const req = Readable.from(raw ? [Buffer.from(raw)] : []);
  req.method = method; req.headers = headers;
  const res = new PassThrough();
  const out = { status: 200, headers: {}, body: null, data: Buffer.alloc(0) };
  const chunks = [];
  res.on('data', (c) => chunks.push(c));
  const finished = new Promise((r) => res.on('end', r));
  let viaJson = false;
  res.writeHead = (st, h) => { out.status = st; out.headers = h || {}; return res; };
  const readBody = (rq) => new Promise((resolve) => { let b = ''; rq.on('data', (c) => { b += c; }); rq.on('end', () => resolve(b)); });
  await api.handleHttp(req, res, new URL('http://x' + path + '?' + new URLSearchParams(query)), path, {
    json: (_res, b, st = 200) => { viaJson = true; out.status = st; out.body = b; res.end(); }, readBody,
  });
  if (!viaJson && !res.writableEnded) await new Promise((r) => res.on('finish', r));
  await finished;
  out.data = Buffer.concat(chunks);
  return out;
}
const native = (over = {}) => ({ title: 'Native', slot: 'cell', sources: { demo: { kind: 'push' } }, store: { qty: 2 }, state: { tab: 0 }, view: { type: 'stack', children: [{ type: 'text', text: 'CPU {{demo.cpu|pct}}' }] }, ...over });

await test('a native widget\'s doc: kind, view, chipView, when, state, storeDefaults, voice, and html an old client can show', async () => {
  const o = await api.handleMcp('widget_open', { alias: A, id: 'nat', manifest: native({ chip: { view: [{ type: 'text', text: '{{demo.cpu|pct}}', mono: true }] }, when: [{ if: { path: 'demo.cpu', gt: 90 }, do: { kind: 'sound', sound: 'warning' } }] }) });
  assert.ok(o.ok !== false, JSON.stringify(o).slice(0, 300));
  assert.equal(o.kind, 'native');
  assert.ok(!o.problems, 'no problems: ' + JSON.stringify(o.problems));
  assert.ok(o.next.some((n) => /widget\.json/.test(n)) && !o.next.some((n) => /index\.html/.test(n)), 'next says widget.json, not index.html');
  const d = (await http('GET', '/api/widgets/doc', { query: { project: A, id: 'nat' } })).body;
  assert.equal(d.ok, true);
  assert.equal(d.kind, 'native');
  assert.equal(d.view.type, 'stack');
  assert.equal(d.chipView.length, 1);
  assert.equal(d.when.length, 1);
  assert.deepEqual(d.state, { tab: 0 });
  assert.deepEqual(d.storeDefaults, { qty: 2 });
  assert.equal(typeof d.voice, 'boolean');
  assert.equal(d.widget.kind, 'native');
  assert.equal(d.widget.chipLive, true, 'a chip.view is its face');
  // The html is a whole frame document an older client loads as today: the CSP, the runtime's handshake, the words.
  assert.match(d.html, /<meta http-equiv="Content-Security-Policy"/);
  assert.match(d.html, /window\.__CRUNDI_BOOT__/);
  assert.match(d.html, /This widget needs a newer Crundi/);
  assert.match(d.html, /Update the app, or reload this page if Crundi was just updated\./);
  assert.doesNotMatch(d.html, /CPU \{\{/, 'the view is not in the old client\'s page');
  const c = (await http('GET', '/api/widgets/doc', { query: { project: A, id: 'nat', chip: '1' } })).body;
  assert.match(c.html, /Update Crundi/);
  assert.doesNotMatch(c.html, /needs a newer Crundi/);
  const list = (await http('GET', '/api/widgets', { query: { project: A } })).body;
  assert.equal(list.widgets.find((w) => w.id === 'nat').kind, 'native');
  const told = (await api.handleMcp('widget_list', { alias: A })).widgets.find((w) => w.id === 'nat');
  assert.equal(told.kind, 'native', 'widget_list tells Claude which kind it is');
});

await test('a complex widget\'s doc is as before: no native fields, the author\'s page in the frame', async () => {
  await api.handleMcp('widget_open', { alias: A, id: 'old', manifest: { title: 'Old', slot: 'cell' }, html: '<div class="c-card" id="x">Hello</div><script>crundi.onData(function(){})</script>' });
  const d = (await http('GET', '/api/widgets/doc', { query: { project: A, id: 'old' } })).body;
  for (const k of ['kind', 'view', 'chipView', 'when', 'state', 'storeDefaults', 'voice']) assert.ok(!(k in d), `no ${k} on a complex doc`);
  assert.deepEqual(Object.keys(d).sort(), ['actions', 'grant', 'html', 'ok', 'problems', 'rev', 'widget']);
  assert.equal(d.widget.kind, 'complex');
  assert.equal((await api.handleMcp('widget_list', { alias: A })).widgets.find((w) => w.id === 'old').kind, 'complex');
  // Byte for byte what the frame got before 6b, apart from the parts 6a owns (the fonts, the tokens, the kit, the runtime).
  const skeleton = d.html.replace(/<style data-crundi>[\s\S]*?<\/style>/g, '<style data-crundi/>').replace(/<script data-crundi>[\s\S]*?<\/script>/g, '<script data-crundi/>');
  assert.equal(skeleton, '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src \'none\'; frame-src \'none\'; form-action \'none\'; base-uri \'none\'"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="dark"><title>Old</title><style data-crundi/><script data-crundi/><script data-crundi/></head><body><div class="c-card" id="x">Hello</div><script>crundi.onData(function(){})</script></body></html>');
  assert.equal(d.html, (await buildDoc(A, 'old')).html);
});

await test('a native widget the lint refuses: the reason in problems, widget_get and faults; view null with the first error', async () => {
  const o = await api.handleMcp('widget_open', { alias: A, id: 'badnat', manifest: native({ view: { type: 'stack', children: [{ type: 'map', center: [0, 0] }, { type: 'grid', columns: 7, children: [] }] } }) });
  assert.ok(o.ok !== false);
  assert.ok(o.problems.some((p) => /"map" is not a native component\. Native components: stack, row, .*Set "complex": true to build this widget in HTML instead\./.test(p)), JSON.stringify(o.problems));
  assert.ok(o.problems.some((p) => /^view\.children\[1\]\.columns: 7 is more than 6/.test(p)), JSON.stringify(o.problems));
  assert.ok(o.next.some((n) => /Fix the lint errors/.test(n)));
  assert.ok(o.lint && o.lint.errors.length >= 2);
  const d = (await http('GET', '/api/widgets/doc', { query: { project: A, id: 'badnat' } })).body;
  assert.equal(d.kind, 'native');
  assert.equal(d.view, null);
  assert.match(d.error, /"map" is not a native component/);
  assert.match(d.html, /needs a newer Crundi/, 'an old client still gets a page it can show');
  // A save that brings the error in: the lint's words become the widget's faults.
  store.writeSource(A, 'nat', { manifest: native({ view: { type: 'stack', gap: 10, children: [] } }) });
  const g = await api.handleMcp('widget_get', { alias: A, id: 'nat' });
  assert.ok(g.faults.some((f) => /gap/.test(f.message) && f.where === 'widget.json'), JSON.stringify(g.faults));
  assert.ok(g.lint.errors.some((e) => /gap/.test(e)));
  store.writeSource(A, 'nat', { manifest: native() });
  const g2 = await api.handleMcp('widget_get', { alias: A, id: 'nat' });
  assert.equal(g2.faults.length, 0);
  assert.ok(!g2.lint);
});

await test('uploads: kept in the widget\'s files/, names made safe, limits said as the reason', async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const r = await http('POST', '/api/widgets/upload', { body: { project: A, id: 'nat', name: '../my photo?.png', mime: 'image/png', data: png.toString('base64') } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const f = r.body.file;
  assert.match(f.ref, /^files\/\d+-\.\._my_photo_\.png$/, 'the one safe-name rule (F253): the separator is a _, not a way out');
  assert.equal(f.name, '.._my_photo_.png');
  assert.equal(f.size, png.length);
  assert.equal(f.mime, 'image/png');
  assert.equal(f.path, join(tmp, 'data', 'widgets', 'demo', 'nat', 'files', f.ref.slice(6)));
  assert.ok(readFileSync(f.path).equals(png));
  assert.equal(store.safeFileName('a'.repeat(100) + '.jpg').length, 80);
  assert.ok(store.safeFileName('a'.repeat(100) + '.jpg').endsWith('.jpg'));
  const keep = { ...store.LIMITS };
  try {
    store.LIMITS.file = 10; store.LIMITS.video = 20;
    assert.deepEqual(store.saveUpload(A, 'nat', { name: 'x.jpg', mime: 'image/jpeg', data: Buffer.alloc(11) }), { ok: false, error: 'it is larger than 0.00000953674316 MB'.replace(/0\.0+\d+/, String(10 / 1048576)), status: 413 });
    assert.equal(store.saveUpload(A, 'nat', { name: 'v.webm', mime: 'video/webm', data: Buffer.alloc(15) }).ok, true, 'a video may be larger');
    store.LIMITS.files = store.filesBytes(A, 'nat') + 5; store.LIMITS.file = 1e9;
    const full = store.saveUpload(A, 'nat', { name: 'y.png', data: Buffer.alloc(6) });
    assert.equal(full.ok, false);
    assert.equal(full.error, `This widget keeps ${store.LIMITS.files / 1048576} MB of files at most. Remove some first.`);
    store.LIMITS.video = 30;
    const big = await http('POST', '/api/widgets/upload', { body: { project: A, id: 'nat', name: 'z.png', data: 'x'.repeat(200 * 1024) } });
    assert.equal(big.status, 413, 'an upload over the cap is refused before it is read');
  } finally { Object.assign(store.LIMITS, keep); }
  assert.equal(store.LIMITS.files, 200 * 1024 * 1024);
  assert.equal(store.LIMITS.file, 20 * 1024 * 1024);
  assert.equal(store.LIMITS.video, 60 * 1024 * 1024);
  assert.equal((await http('POST', '/api/widgets/upload', { body: { project: A, id: 'nope', name: 'a', data: 'AA==' } })).status, 404);
  assert.equal((await http('POST', '/api/widgets/upload', { body: { project: A, id: 'nat', name: 'a', data: '' } })).body.error, 'the file is empty');
  // (F145) A body said to be over the cap is refused on its Content-Length, unread, and its connection closed.
  const said = await http('POST', '/api/widgets/upload', { body: { project: A, id: 'nat', name: 'a', data: 'AA==' }, headers: { 'content-length': String(81 * 1024 * 1024) } });
  assert.equal(said.status, 413); assert.equal(said.body.error, 'it is larger than 60 MB');
  // Base64 that is not base64 is refused, not decoded into a damaged file.
  for (const data of ['AA=A', 'not base64!', 'A']) assert.equal((await http('POST', '/api/widgets/upload', { body: { project: A, id: 'nat', name: 'a.txt', data } })).body.error, 'the file did not arrive whole', data);
  assert.equal(store.saveUpload(A, 'nat', { name: 'w.txt', data: 'AAAA\nAAAA' }).ok, true, 'wrapped base64 is fine');
  // Two uploads at once that would each fit, but not both: one is refused (the check and the write do not interleave).
  const keep2 = { ...store.LIMITS };
  try {
    store.LIMITS.files = store.filesBytes(A, 'nat') + 6;
    const two = await Promise.all(['p.bin', 'q.bin'].map((name) => http('POST', '/api/widgets/upload', { body: { project: A, id: 'nat', name, data: Buffer.alloc(4).toString('base64') } })));
    assert.deepEqual(two.map((x) => x.status).sort(), [200, 413]);
  } finally { Object.assign(store.LIMITS, keep2); }
});

await test('one safe-name rule (F253): safeFileName follows safe-names.json row by row, and every kept name stays in files/', async () => {
  const rows = readJson(`${FX}/safe-names.json`).names;
  assert.ok(rows.length >= 10);
  for (const r of rows) assert.equal(store.safeFileName(r.in), r.out, JSON.stringify(r.in));
  const dir = store.filesDirOf(A, 'nat');
  const fetchRef = (ref) => http('GET', '/api/widgets/file', { query: { project: A, id: 'nat', path: ref } });
  const names = [...rows.map((r) => r.in), 'C:\\Users\\me\\..\\..\\evil.txt', '..\\..\\x.bin', '/etc/passwd', '..', 'notes.', '数'.repeat(100) + '.csv'];
  for (const name of names) {
    const want = store.safeFileName(name);
    assert.ok(!/[\\/]/.test(want) && want !== '..' && want !== '.', `${JSON.stringify(name)}: no separator, never "." or ".."`);
    for (let twice = 0; twice < 2; twice++) {
      const s = store.saveUpload(A, 'nat', { name, data: Buffer.from('k') });
      assert.equal(s.ok, true, `${JSON.stringify(name)}: ${s.error}`);
      assert.equal(s.file.name, want, 'the kept name is the safe name');
      assert.equal(dirname(s.file.path), dir, `${JSON.stringify(name)}: kept in files/`);
      assert.match(s.file.ref, /^files\/\d+-(\d+-)?[^/\\]+$/);
      assert.ok(Buffer.byteLength(s.file.ref.slice(6)) <= 255, 'a name a folder takes (255 bytes), the same millisecond twice too');
      assert.ok(!s.file.ref.endsWith('.'), 'no trailing dot on disk, which Windows would drop');
      const got = await fetchRef(s.file.ref);
      assert.equal(got.status, 200, `${JSON.stringify(name)}: served by its ref`);
      assert.equal(store.listFiles(A, 'nat').find((x) => x.ref === s.file.ref).name, want, 'listed under its safe name');
      store.removeFile(A, 'nat', s.file.ref);
    }
  }
  // A capture kept before this rule (an ASCII name, by the old one) still resolves and lists as it did.
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, '1734567890123-my_photo_.png'), 'old');
  const old = await fetchRef('files/1734567890123-my_photo_.png');
  assert.equal(old.status, 200);
  assert.equal(store.listFiles(A, 'nat').find((x) => x.ref === 'files/1734567890123-my_photo_.png').name, 'my_photo_.png');
  store.removeFile(A, 'nat', 'files/1734567890123-my_photo_.png');
  // A ref that tries to leave files/ is refused, Windows separators too.
  for (const bad of ['files/../widget.json', 'files/..\\widget.json', 'files/a/b', 'files/..']) assert.notEqual((await fetchRef(bad)).status, 200, bad);
});

await test('the schema\'s limits are the store\'s (F154): uploads, a widget\'s files, the largest download', () => {
  const L = schema.limits;
  assert.equal(L.upload, store.LIMITS.file);
  assert.equal(L.uploadVideo, store.LIMITS.video);
  assert.equal(L.uploadsPerWidget, store.LIMITS.files);
  assert.equal(L.download, store.LIMITS.serve);
  assert.equal(L.manifest, store.LIMITS.manifest);
});

await test('the file route: the widget\'s folder, its files and its project, nothing else', async () => {
  const logged = [];
  const warn = console.warn; console.warn = (...a) => logged.push(a.join(' '));
  try { await fileRoute(logged); } finally { console.warn = warn; }
});
async function fileRoute(logged) {
  const src = store.sourceDir(A, 'nat');
  writeFileSync(join(src, 'notes.txt'), 'own file');
  mkdirSync(join(proj, 'docs'), { recursive: true });
  writeFileSync(join(proj, 'docs', 'logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  writeFileSync(join(proj, 'page.html'), '<script>alert(1)</script>');
  writeFileSync(join(tmp, 'secret.txt'), 'outside');
  const get = (p, extra = {}) => http('GET', '/api/widgets/file', { query: { project: A, id: 'nat', path: p, ...extra } });
  let r = await get('./notes.txt');
  assert.equal(r.status, 200); assert.equal(r.data.toString(), 'own file');
  assert.match(r.headers['Content-Disposition'], /^attachment;/, 'text is never shown in place');
  assert.match(r.headers['Content-Security-Policy'], /sandbox/);
  assert.equal(r.headers['X-Content-Type-Options'], 'nosniff');
  const ref = store.listFiles(A, 'nat').find((f) => f.mime === 'image/png').ref;
  r = await get(ref);
  assert.equal(r.status, 200); assert.equal(r.headers['Content-Type'], 'image/png'); assert.match(r.headers['Content-Disposition'], /^inline; filename="\.\._my_photo_\.png"/);
  r = await get(ref, { download: '1' });
  assert.match(r.headers['Content-Disposition'], /^attachment; filename="\.\._my_photo_\.png"/);
  r = await get('docs/logo.svg');
  assert.equal(r.status, 200, 'project-relative'); assert.match(r.headers['Content-Security-Policy'], /sandbox/, 'an SVG cannot run as the page');
  r = await get('page.html');
  assert.equal(r.headers['Content-Type'], 'application/octet-stream'); assert.match(r.headers['Content-Disposition'], /^attachment/);
  r = await http('HEAD', '/api/widgets/file', { query: { project: A, id: 'nat', path: './notes.txt' } });
  assert.equal(r.status, 200); assert.equal(r.headers['Content-Length'], 8); assert.equal(r.data.length, 0, 'HEAD: the size, no body');
  r = await http('GET', '/api/widgets/file', { query: { project: A, id: 'nat', path: './notes.txt' }, headers: { range: 'bytes=4-' } });
  assert.equal(r.status, 206); assert.equal(r.data.toString(), 'file'); assert.equal(r.headers['Content-Range'], 'bytes 4-7/8');
  assert.deepEqual(byteRange('bytes=-3', 8), { start: 5, end: 7 });
  assert.equal(byteRange('bytes=9-', 8).bad, true);
  // (F144) An empty file comes whole, 0 bytes, whatever Range asks; never a 416.
  writeFileSync(join(store.sourceDir(A, 'nat'), 'empty.txt'), '');
  r = await http('GET', '/api/widgets/file', { query: { project: A, id: 'nat', path: './empty.txt' }, headers: { range: 'bytes=0-' } });
  assert.equal(r.status, 200); assert.equal(r.headers['Content-Length'], 0); assert.equal(r.data.length, 0);
  // (F154) filename* encodes every character RFC 5987 does not allow as it is, ' ( ) * too.
  assert.equal(rfc5987("it's (1)*.txt"), 'it%27s%20%281%29%2A.txt');
  assert.equal(rfc5987('naïve!.txt'), 'na%C3%AFve!.txt');
  const refused = ['../secret.txt', './../../secret.txt', 'docs/../../secret.txt', join(tmp, 'secret.txt'), 'C:\\Windows\\win.ini', '~/secret.txt', 'files/../meta.json', 'docs', './', 'files/', ''];
  for (const p of refused) {
    r = await get(p);
    assert.equal(r.status, 404, `refused: ${p}`); assert.equal(r.body.error, 'Not found', `refused: ${p} -> ${JSON.stringify(r.body)}`);
  }
  r = await get('docs/gone.png');
  assert.equal(r.status, 404); assert.equal(r.body.error, 'the file is no longer there');
  // A link out of the project, and a grant that names an outside file, widen nothing.
  let linked = true;
  try { symlinkSync(join(tmp, 'secret.txt'), join(proj, 'docs', 'out.txt')); } catch { linked = false; console.log('       (no symlinks here: the link case is skipped)'); }
  if (linked) { r = await get('docs/out.txt'); assert.equal(r.status, 404, 'a link out'); }
  await api.handleMcp('widget_open', { alias: A, id: 'nat', manifest: native({ sources: { demo: { kind: 'push' }, out: { kind: 'file', path: join(tmp, 'secret.txt') } } }) });
  const g = store.grantState(A, 'nat', store.readManifest(A, 'nat').manifest);
  assert.ok(g.needed); assert.equal(store.grant(A, 'nat', g.hash).ok, true);
  r = await get(join(tmp, 'secret.txt'));
  assert.equal(r.status, 404, 'granted to read, still not served');
  const keep = store.LIMITS.serve;
  try { store.LIMITS.serve = 4; r = await get('./notes.txt'); assert.equal(r.status, 413); assert.equal(r.body.error, `it is larger than ${4 / 1048576} MB`); }
  finally { store.LIMITS.serve = keep; }
  assert.equal(store.LIMITS.serve, 200 * 1024 * 1024);
  assert.ok(logged.some((l) => /file refused, a path that climbs out with "\.\.": \.\.\/secret\.txt/.test(l)), 'the reason goes to the server\'s log');
  await api.handleMcp('widget_open', { alias: A, id: 'nat', manifest: native() });
}

await test('a capture the store no longer names is removed; one an event still names stays', () => {
  const a = store.saveUpload(A, 'nat', { name: 'a.jpg', mime: 'image/jpeg', data: Buffer.from('a') }).file;
  const b = store.saveUpload(A, 'nat', { name: 'b.jpg', mime: 'image/jpeg', data: Buffer.from('b') }).file;
  store.storeSet(A, 'nat', 'photo', { ref: a.ref, name: a.name });
  store.storeSet(A, 'nat', 'photo2', [{ ref: b.ref }]);
  store.addEvent(A, 'nat', 'sent', { file: b.ref });
  store.storeSet(A, 'nat', 'photo', null);
  store.storeSet(A, 'nat', 'photo2', []);
  assert.ok(!existsSync(a.path), 'removed: nothing names it');
  assert.ok(existsSync(b.path), 'kept: an event names it');
  store.drainEvents(A, 'nat');
});

await test('a capture moved from one key to another by widget_set_data stays; one named only deep in the store stays (F142, F143)', async () => {
  const c = store.saveUpload(A, 'nat', { name: 'c.jpg', mime: 'image/jpeg', data: Buffer.from('c') }).file;
  store.storeSet(A, 'nat', 'from', { ref: c.ref });
  const r = await api.handleMcp('widget_set_data', { alias: A, id: 'nat', store: { from: null, to: { ref: c.ref } } });
  assert.deepEqual(r, { ok: true, storeSet: ['from', 'to'] });
  assert.ok(existsSync(c.path), 'moved, not removed');
  // Deeper than any depth limit, and past 2,000 items of a list: still named, so still kept.
  let deep = { ref: c.ref }; for (let i = 0; i < 40; i++) deep = { in: deep };
  const long = Array.from({ length: 2500 }, () => 0); long.push(c.ref);
  store.storeSet(A, 'nat', 'deep', deep);
  store.storeSet(A, 'nat', 'long', long);
  store.storeSet(A, 'nat', 'to', null);
  assert.ok(existsSync(c.path), 'kept: named deep in the store');
  store.storeSet(A, 'nat', 'deep', null);
  assert.ok(existsSync(c.path), 'kept: named past 2,000 items');
  store.storeSet(A, 'nat', 'long', null);
  assert.ok(!existsSync(c.path), 'removed once nothing names it');
  // Over the limit: none of the keys is set.
  const big = 'x'.repeat(store.LIMITS.store);
  assert.equal(store.storeSetMany(A, 'nat', [['a1', 1], ['a2', big]]).ok, false);
  assert.ok(!('a1' in store.storeAll(A, 'nat')), 'all or none');
});

await test('write actions: sqlite binds its parameters, file appends and sets a key atomically, both approved once', async () => {
  let sqlite = null;
  try { sqlite = await import('node:sqlite'); } catch { console.log('       (no node:sqlite here: the sqlite case is skipped)'); }
  const manifest = native({ actions: {
    add: { kind: 'sqlite', path: './notes.db', sql: 'insert into notes (text, n) values (:text, :n)' },
    line: { kind: 'file', path: './log/out.txt', write: 'append-line', line: '{{who}}: {{text}}' },
    obj: { kind: 'file', path: './log.jsonl', write: 'append-json' },
    flag: { kind: 'file', path: './cfg.json', write: 'set-json', key: 'flags.{{name}}' },
    out: { kind: 'file', path: 'docs/../../x.txt', write: 'append-line' },
  } });
  const o = await api.handleMcp('widget_open', { alias: A, id: 'wr', manifest });
  assert.ok(o.problems && o.problems.some((p) => /actions\.out/.test(p) && /\.\./.test(p)), JSON.stringify(o.problems));
  const items = store.privileged(A, manifest, 'wr');
  assert.ok(items.some((i) => i.what === 'action: write to a database' && /notes\.db: insert into notes/.test(i.detail)));
  assert.ok(items.some((i) => i.what === 'action: write a file' && i.name === 'flag'));
  const call = (name, params) => http('POST', '/api/widgets/call', { body: { project: A, id: 'wr', op: 'action', args: { name, params } } }).then((r) => r.body);
  const no = await call('line', { who: 'a', text: 'b' });
  assert.equal(no.ok, false); assert.equal(no.needsGrant, true, 'waits for the owner');
  assert.ok(!existsSync(join(store.sourceDir(A, 'wr'), 'log', 'out.txt')));
  const g = store.grantState(A, 'wr', manifest);
  assert.equal(store.grant(A, 'wr', g.hash).ok, true);
  if (sqlite) {
    const db0 = new sqlite.DatabaseSync(join(store.sourceDir(A, 'wr'), 'notes.db')); db0.exec('create table notes (text text, n integer)'); db0.close();
    const evil = "it's'); drop table notes; --";
    const r = await call('add', { text: evil, n: 3 });
    assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(r.changes, 1);
    const db = new sqlite.DatabaseSync(join(store.sourceDir(A, 'wr'), 'notes.db'), { readOnly: true });
    assert.deepEqual(db.prepare('select text, n from notes').all().map((x) => ({ ...x })), [{ text: evil, n: 3 }], 'a value with a quote stays data');
    db.close();
    // (A changed action asks for approval again; each is approved here, so the refusal is the SQL's.)
    const withSql = (sql) => { const m = { ...manifest, actions: { ...manifest.actions, add: { kind: 'sqlite', path: './notes.db', sql } } }; store.writeSource(A, 'wr', { manifest: m }); store.grant(A, 'wr', store.grantState(A, 'wr', m).hash); };
    withSql('select * from notes');
    assert.match((await call('add', {})).error, /insert, update, delete or replace, not "select"/);
    withSql('delete from notes; delete from other');
    assert.match((await call('add', {})).error, /one statement/);
    store.writeSource(A, 'wr', { manifest });
  }
  // (The grant follows the manifest: each change above asked again; the same manifest is approved again here.)
  store.grant(A, 'wr', store.grantState(A, 'wr', manifest).hash);
  assert.equal((await call('line', { who: 'ann', text: 'one\ntwo' })).ok, true);
  assert.equal((await call('line', { who: 'bo', text: 'three' })).ok, true);
  assert.equal(readFileSync(join(store.sourceDir(A, 'wr'), 'log', 'out.txt'), 'utf8'), 'ann: one two\nbo: three\n');
  assert.equal((await call('obj', { a: 1 })).ok, true);
  assert.deepEqual(JSON.parse(readFileSync(join(store.sourceDir(A, 'wr'), 'log.jsonl'), 'utf8')), { a: 1 });
  writeFileSync(join(store.sourceDir(A, 'wr'), 'cfg.json'), JSON.stringify({ keep: true, flags: { old: 1 } }));
  assert.equal((await call('flag', { name: 'dark', value: { on: true } })).ok, true);
  assert.deepEqual(JSON.parse(readFileSync(join(store.sourceDir(A, 'wr'), 'cfg.json'), 'utf8')), { keep: true, flags: { old: 1, dark: { on: true } } });
  assert.ok(!readdirSync(store.sourceDir(A, 'wr')).some((n) => n.endsWith('.tmp')), 'no temp file left: written whole, then renamed');
  assert.match((await call('flag', { name: '__proto__', value: 1 })).error, /cannot be set/);
  assert.match((await call('out', {})).error, /\.\./);
});

await test('the approval line in sentences; its hash covers what a file action writes, and is what it was for a widget of today (F132, F146)', () => {
  const m = native({ allow: ['prompt'], actions: {
    clean: { kind: 'command', run: 'ls build' },
    note: { kind: 'file', path: './notes.jsonl', write: 'append-line', line: '{{text}}' },
    add: { kind: 'sqlite', path: './n.db', sql: 'insert into t(v) values (:v)' },
    ask: { kind: 'prompt', text: 'Look at {{what}}' },
  } });
  const g = store.grantState(A, 'wr', m);
  assert.deepEqual(g.items.map((i) => [i.what, i.detail]), [
    ['Writes to a database', './n.db: insert into t(v) values (:v)'],
    ['Sends a message to the chat', 'Look at {{what}}'],
    ['Runs a command', 'ls build'],
    ['Writes to a file', './notes.jsonl'],
    ['Sends any message to the chat', ''],
  ]);
  const other = store.grantState(A, 'wr', { ...m, actions: { ...m.actions, note: { ...m.actions.note, line: 'rm {{text}}' } } });
  assert.notEqual(other.hash, g.hash, 'another line to write asks again');
  const val = (v) => store.grantState(A, 'wr', { ...m, actions: { ...m.actions, note: { kind: 'file', path: './c.json', write: 'set-json', key: 'k', value: v } } }).hash;
  assert.notEqual(val(1), val(2), 'another fixed value asks again');
  // A widget of today (no file action): the hash of its list as before 6b, so its approval stays.
  const today = { allow: ['prompt'], actions: { run: { kind: 'command', run: 'echo hi' } } };
  assert.equal(store.grantState(A, 'wr', today).hash, store.grantHashOf(store.privileged(A, today, 'wr')));
});

await test('a file write never leaves the project: a linked parent folder, a dangling link, a link made as the target (F136)', async () => {
  const outside = join(tmp, 'outside'); mkdirSync(outside, { recursive: true });
  const own = store.sourceDir(A, 'wr');
  const links = [
    [outside, join(proj, 'out-dir')],                    // a project folder that is a link out
    [outside, join(own, 'own-out')],                     // the widget's own folder, the same
    [join(outside, 'new.txt'), join(proj, 'dangle.txt')], // a link to a file that does not exist yet, outside
    [join(proj, 'kept.txt'), join(proj, 'inside-link.txt')], // a dangling link that stays in the project
  ];
  try { for (const [to, at] of links) symlinkSync(to, at); } catch (err) { console.log('       SKIP: links cannot be made here (' + err.code + '), so the escape cases are NOT checked'); return; }
  const manifest = native({ actions: {
    viaDir: { kind: 'file', path: 'out-dir/sub/x.txt', write: 'append-line', line: 'x' },
    viaOwn: { kind: 'file', path: './own-out/y.json', write: 'set-json', key: 'k' },
    dangle: { kind: 'file', path: 'dangle.txt', write: 'append-line', line: 'x' },
    dangleJson: { kind: 'file', path: 'dangle.txt', write: 'set-json', key: 'k' },
    inside: { kind: 'file', path: 'inside-link.txt', write: 'append-line', line: 'in' },
  } });
  await api.handleMcp('widget_open', { alias: A, id: 'wr', manifest });
  store.grant(A, 'wr', store.grantState(A, 'wr', manifest).hash);
  const call = (name, params = {}) => http('POST', '/api/widgets/call', { body: { project: A, id: 'wr', op: 'action', args: { name, params } } }).then((r) => r.body);
  for (const name of ['viaDir', 'viaOwn', 'dangle', 'dangleJson']) {
    const r = await call(name, { value: 1 });
    assert.equal(r.ok, false, name + ': ' + JSON.stringify(r)); assert.match(r.error, /outside the widget's folder and its project/, name);
  }
  assert.deepEqual(readdirSync(outside), [], 'nothing written or made outside: no sub/, no new.txt, no y.json');
  const r = await call('inside');
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(readFileSync(join(proj, 'kept.txt'), 'utf8'), 'in\n', 'a link that stays in the project writes where it points');
  for (const [, at] of links) rmSync(at, { force: true });
  rmSync(join(proj, 'kept.txt'), { force: true });
  store.writeSource(A, 'wr', { manifest: native() });
});

await test('set-json keeps an existing file\'s mode; append-line keeps one line per write (F147, F148)', async () => {
  const manifest = native({ actions: {
    flag: { kind: 'file', path: 'modes.json', write: 'set-json', key: 'a' },
    line: { kind: 'file', path: 'lines.txt', write: 'append-line', line: '{{text}}' },
  } });
  await api.handleMcp('widget_open', { alias: A, id: 'wr', manifest });
  store.grant(A, 'wr', store.grantState(A, 'wr', manifest).hash);
  const call = (name, params = {}) => http('POST', '/api/widgets/call', { body: { project: A, id: 'wr', op: 'action', args: { name, params } } }).then((r) => r.body);
  writeFileSync(join(proj, 'modes.json'), '{}', { mode: 0o644 });
  chmodSync(join(proj, 'modes.json'), 0o644);
  assert.equal((await call('flag', { value: 1 })).ok, true);
  if (process.platform !== 'win32') assert.equal(statSync(join(proj, 'modes.json')).mode & 0o777, 0o644, 'the mode it had');
  assert.equal((await call('line', { text: 'a\rb\u2028c\u2029d\u0085e\nf' })).ok, true);
  assert.equal(readFileSync(join(proj, 'lines.txt'), 'utf8'), 'a b c d e f\n', 'every line break is a space');
  rmSync(join(proj, 'modes.json')); rmSync(join(proj, 'lines.txt'));
  store.writeSource(A, 'wr', { manifest: native() });
});

await test('widget_set_data { store } sets the store and tells every copy; widget_get gives the store, the files with paths, skipped sounds', async () => {
  told.length = 0;
  const r = await api.handleMcp('widget_set_data', { alias: A, id: 'nat', store: { qty: 5, note: 'hi', gone: null } });
  assert.deepEqual(r, { ok: true, storeSet: ['qty', 'note', 'gone'] });
  assert.deepEqual({ qty: store.storeAll(A, 'nat').qty, note: store.storeAll(A, 'nat').note }, { qty: 5, note: 'hi' });
  assert.ok(told.some((t) => t.kind === 'store' && t.id === 'nat'));
  assert.match((await api.handleMcp('widget_set_data', { alias: A, id: 'nat', store: [1] })).error, /store is an object/);
  assert.match((await api.handleMcp('widget_set_data', { alias: A, id: 'nat' })).error, /store \(\{ key: value \}/);
  const both = await api.handleMcp('widget_set_data', { alias: A, id: 'nat', value: { cpu: 3 }, source: 'demo', store: { qty: 6 } });
  assert.equal(both.ok, true); assert.deepEqual(both.storeSet, ['qty']);
  await http('POST', '/api/widgets/call', { body: { project: A, id: 'nat', op: 'emit', args: { name: '$sound-skipped', payload: { reason: 'no gesture' } } } });
  const g = await api.handleMcp('widget_get', { alias: A, id: 'nat' });
  assert.equal(g.store.qty, 6);
  assert.ok(g.files.length >= 2);
  for (const f of g.files) { assert.equal(f.path, join(tmp, 'data', 'widgets', 'demo', 'nat', 'files', f.ref.slice(6))); assert.ok(f.size >= 1 && f.mime && f.at && f.name); }
  assert.ok(g.events.some((e) => e.name === '$sound-skipped'));
  assert.match(g.soundsSkipped, /1 sound/);
});

await test('a prompt with attach: each file\'s full path on its own line after the text; only the widget\'s files', async () => {
  await api.handleMcp('widget_open', { alias: A, id: 'pr', sessionId: 'chat1', manifest: native({ allow: ['prompt'] }) });
  store.grant(A, 'pr', store.grantState(A, 'pr', store.readManifest(A, 'pr').manifest).hash);
  const f = store.saveUpload(A, 'pr', { name: 'shot.jpg', mime: 'image/jpeg', data: Buffer.from('x') }).file;
  sent.length = 0;
  const call = (args) => http('POST', '/api/widgets/call', { body: { project: A, id: 'pr', op: 'prompt', args } }).then((r) => r.body);
  assert.equal((await call({ text: 'Describe this photo', attach: [f.ref] })).ok, true);
  assert.deepEqual(sent, [{ chat: 'chat1', text: 'Describe this photo\n\n' + f.path }]);
  assert.match((await call({ text: 'x', attach: ['../../etc/passwd'] })).error, /not one of this widget's files/);
  // (F150) A project file or the widget's own folder is not a capture, even when it is there.
  writeFileSync(join(proj, 'readme.txt'), 'x'); writeFileSync(join(store.sourceDir(A, 'pr'), 'own.txt'), 'x');
  for (const ref of ['readme.txt', './own.txt', 'files/../widget.json']) assert.match((await call({ text: 'x', attach: [ref] })).error, /not one of this widget's files/, ref);
  rmSync(join(proj, 'readme.txt'));
  assert.equal(sent.length, 1);
  assert.equal((await call({ text: 'plain' })).ok, true);
  assert.equal(sent[1].text, 'plain');
  // (F215) A widget opened from no chat (a seed) says so, as the reason after the step's words.
  await api.handleMcp('widget_open', { alias: A, id: 'pr2', manifest: native({ allow: ['prompt'] }) });
  store.grant(A, 'pr2', store.grantState(A, 'pr2', store.readManifest(A, 'pr2').manifest).hash);
  const r = (await http('POST', '/api/widgets/call', { body: { project: A, id: 'pr2', op: 'prompt', args: { text: 'x' } } })).body;
  assert.deepEqual(r, { ok: false, error: 'this widget was not opened from a chat, so there is no chat to tell', noChat: true });
});

await test('deleting a widget deletes its files; widget_scope copies them', async () => {
  const f = store.saveUpload(A, 'nat', { name: 'keep.png', data: Buffer.from('k') }).file;
  const r = await api.handleMcp('widget_scope', { alias: A, id: 'nat', global: true });
  assert.equal(r.ok, true, JSON.stringify(r));
  const moved = store.listFiles(store.GLOBAL, 'nat').find((x) => x.name === 'keep.png');
  assert.ok(moved && readFileSync(moved.path).toString() === 'k', 'copied with the widget');
  assert.ok(!existsSync(f.path), 'the old state folder went');
  assert.equal((await http('GET', '/api/widgets/file', { query: { project: A, id: 'nat', path: moved.ref } })).status, 200, 'served from its new home');
  await api.handleMcp('widget_scope', { alias: A, id: 'nat', global: false });
  const back = store.listFiles(A, 'nat').find((x) => x.name === 'keep.png');
  assert.ok(back);
  await api.handleMcp('widget_close', { alias: A, id: 'nat', remove: true });
  assert.ok(!existsSync(store.filesDirOf(A, 'nat')), 'files/ deleted with the widget');
  assert.ok(!existsSync(back.path));
});

await test('widget_guide: the HTML guide, then GUIDE-native.md with the components from the schema', async () => {
  const g = (await api.handleMcp('widget_guide', {})).content[0].text;
  assert.match(g, /^# Building a Crundi widget\n\nBuild native widgets first \(below\); write HTML only when the widget needs script\.\n\n/, 'the native-first line under the title');
  const at = g.indexOf('# Native widgets');
  assert.ok(at > 0 && at > g.indexOf('# Building a Crundi widget'), 'native after the HTML guide');
  assert.ok(!g.includes('{{COMPONENTS}}'));
  assert.ok(g.includes('- `metric`: '), 'the components list');
});

await test('the harness draws a native widget with the web renderer in the page, no frame, and lints its root', async () => {
  const d = await buildDoc(A, 'pr', { harness: true });
  const page = await buildHarnessPage({ doc: d.html, title: d.title, frame: 'dock', data: { demo: { value: { cpu: 4 } } }, native: d.native, check: ['f1'] });
  assert.doesNotMatch(page, /<iframe/);
  assert.match(page, /<template id="hz-native"><\/template>/);
  assert.match(page, /window\.CrundiNative = \{/, 'the renderer itself');
  assert.match(page, /\.wv-root \{/, 'its CSS');
  assert.match(page, /window\.CRUNDI_ICONS=/);
  assert.match(page, /window\.__crundiLint = function \(crundi, root\)/);
  assert.match(page, /CrundiNative\.mount\(host/);
  const payload = JSON.parse(/window\.__HZ__=(\{.*?\});<\/script>/s.exec(page)[1]);
  assert.equal(payload.native.view.type, 'stack'); assert.deepEqual(payload.check, ['f1']);
  assert.equal((page.match(/<\/script>/g) || []).length, (page.match(/<script>/g) || []).length, 'no script ended early');
  const old = await buildDoc(A, 'old', { harness: true });
  assert.match(await buildHarnessPage({ doc: old.html, title: 'Old', frame: 'cell', data: {} }), /<iframe class="wf-frame" id="hz-frame"/, 'a complex widget keeps its frame');
});

await test('seeds: every one lints clean, and a second run leaves everything as the first did', async () => {
  const { seed, seedSet, GROUPS } = await import('./seed-widgets.mjs');
  const set = seedSet();
  for (const w of set) {
    const l = N.lintNative(w.manifest, { icons: iconNames });
    assert.ok(l.ok, `${w.id}: ${l.errors.map(N.problemText).join('; ')}`);
    assert.deepEqual(l.warnings.map(N.problemText), [], `${w.id} lints without a warning (one primary each, F98)`);
  }
  assert.deepEqual(set.map((w) => w.id).slice(0, 4), ['server', 'task-progress', 'release-builds', 'ci-chip']);
  const inGroups = GROUPS.flatMap((g) => g[2]);
  for (const c of Object.keys(schema.components)) assert.ok(inGroups.includes(c), `${c} is in a seed group`);
  const data = join(tmp, 'seed-data');
  const folder = join(tmp, 'seed-proj');
  const snap = () => {
    const out = {};
    const walk = (d, rel) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) walk(p, rel + e.name + '/'); else if (!/meta\.json$/.test(e.name)) out[rel + e.name] = readFileSync(p, 'utf8'); } };
    walk(join(folder, '.crundi', 'widgets'), 'src/'); walk(join(data, 'widgets'), 'state/');
    return out;
  };
  // As owner-try.sh runs it: its own process (the data folder is read once, when Crundi's config loads).
  const { spawnSync } = await import('node:child_process');
  const env = { ...process.env, DATA_DIR: '', DOTENV_PATH: '', PROJECTS_DIR: '', TRY_DIR: '' };
  const run = (...args) => spawnSync(process.execPath, ['--no-warnings', join(root, 'scripts', 'seed-widgets.mjs'), ...args], { env, encoding: 'utf8' });
  const r1 = run(data, 'tryseed', folder);
  assert.equal(r1.status, 0, r1.stdout + r1.stderr);
  assert.match(r1.stdout, new RegExp(`Seeded ${set.length} native widget\\(s\\)`));
  assert.match(r1.stdout, /skipped pomodoro: not on this machine/, 'the complex ones of today are said to be missing here');
  const one = snap();
  assert.ok(Object.keys(one).some((k) => k === 'src/server/widget.json') && Object.keys(one).some((k) => k === 'src/release-builds/artefacts/crundi-1.31.0.apk'));
  // (F214, F97) What the pictures, sounds and downloads name is there: in its own folder, the project, its files.
  for (const k of ['src/content/preview.png', 'src/content/chime.wav']) assert.ok(one[k] !== undefined, k);
  assert.ok(existsSync(join(folder, 'docs', 'logo.png')), 'the project picture');
  const ownStore = (id) => JSON.parse(readFileSync(join(data, 'widgets', 'tryseed', id, 'store.json'), 'utf8'));
  const photo = ownStore('content').photo;
  assert.match(photo.ref, /^files\/\d+-photo\.png$/); assert.equal(photo.mime, 'image/png');
  assert.ok(readFileSync(join(data, 'widgets', 'tryseed', 'content', 'files', photo.ref.slice(6))).subarray(1, 4).toString() === 'PNG', 'a real picture');
  assert.match(ownStore('content').memo.ref, /\.wav$/);
  assert.ok(ownStore('capture').many.every((f) => existsSync(join(data, 'widgets', 'tryseed', 'capture', 'files', f.ref.slice(6)))));
  const rb = JSON.parse(one['src/release-builds/fixtures/sample.json']);
  assert.ok(rb.builds.artefacts.every((a) => a.path.startsWith('./artefacts/')), 'the fixture names the seeded files');
  // (F213) Dated from the seed's anchor, not 19 Dec 2026: the countdown that "Ended" ended before now.
  const anchor = JSON.parse(readFileSync(join(data, 'seed-widgets.json'), 'utf8')).anchor;
  assert.ok(Math.abs(anchor - Date.now()) < 5 * 60000, 'anchored now');
  const cd = JSON.parse(one['src/progress-set/widget.json']);
  const tos = (JSON.stringify(cd).match(/"to":"\d{4}-[^"]+"/g) || []).map((x) => Date.parse(x.slice(6, -1)));
  assert.ok(tos.length, 'a dated countdown');
  assert.ok(tos.some((t) => t < Date.now()) && tos.every((t) => Math.abs(t - Date.now()) < 86400000), 'countdown targets around now: ' + tos.map((t) => new Date(t).toISOString()));
  // (F98) The Inputs widget's one form carries the write-back and the prompt.
  const inputs = JSON.parse(one['src/inputs/widget.json']);
  assert.equal((JSON.stringify(inputs.view).match(/"type":"form"/g) || []).length, 1);
  const r2 = run(data, 'tryseed');
  assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.match(r2.stdout, /; 0 changed\./, 'nothing changed the second time');
  assert.deepEqual(snap(), one);
  const live = run(join(tmp, '.config', 'crundi', 'data'), 'x');
  assert.equal(live.status, 1); assert.match(live.stderr, /live server's data/);
  assert.equal((await seed({ dataDir: join(tmp, 'other'), project: 'x' })).ok, false, 'in a process whose data folder is another, it refuses');
  // (Decision 17) Only inside the try's own folder (the data folder's parent): a folder given outside it,
  // or an alias that names a real project under the projects folder, is refused and nothing is written.
  const tryDir = join(tmp, 'try17'), outside = join(tmp, 'elsewhere17'), projects = join(tmp, 'projects17');
  mkdirSync(join(projects, 'crundi'), { recursive: true });
  const g1 = run(join(tryDir, 'devdata'), 'tryseed', outside);
  assert.equal(g1.status, 1); assert.match(g1.stderr, /outside this try's folder/);
  assert.ok(!existsSync(outside), 'the folder outside the try is not made');
  const g2 = spawnSync(process.execPath, ['--no-warnings', join(root, 'scripts', 'seed-widgets.mjs'), join(tryDir, 'devdata'), 'crundi', join(tryDir, 'devproj')], { env: { ...env, PROJECTS_DIR: projects }, encoding: 'utf8' });
  assert.equal(g2.status, 1, g2.stdout + g2.stderr); assert.match(g2.stderr, /The project "crundi" is .*outside this try's folder/);
  assert.deepEqual(readdirSync(join(projects, 'crundi')), [], 'nothing is written into the real project');
});

await test('capability widgets-native, after widget-meta', async () => {
  const { serverCapabilities } = await import('../src/client-version.js');
  const caps = serverCapabilities();
  assert.ok(caps.indexOf('widgets-native') > caps.indexOf('widget-meta') && caps.indexOf('widget-meta') >= 0);
});

api.stop();

rmSync(tmp, { recursive: true, force: true });
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
