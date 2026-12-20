#!/usr/bin/env node
/**
 * Native widgets and the server of before 6b, both ways (docs/build/redesign-6.md, delivery 6b; spec 6.1).
 *
 * One scenario runs through every /api/widgets route and every widget_ tool with widgets of today (HTML,
 * a chip with a tone, sources, fixtures, command / prompt / event actions, an action of a write kind 6b
 * adds, a prompt with attach, a store push) and records what each answers, made comparable (the temp
 * folder, times and ages taken out). scripts/fixtures/widgets-before-6b.json is the same scenario run on the
 * server code from before 6b (run head 9d085734). It runs twice, each pass in a process of its own (its own temp
 * data folder, so the passes cannot see each other's widgets):
 *
 *   pass "off": the switch forced off (setNativeWidgetsForTests(false)). Every answer equals the record exactly,
 *     and what 6b adds is refused (a widget.json with a view, the upload and file routes, the capability, the
 *     native guide and tool words).
 *   pass "on": the switch as shipped (on). The same complex-widget scenario answers as the record did, apart from
 *     the additions 6b makes, each named in ON_ADDS / ON_CHANGES below with why; anything else that differs fails.
 *     And an old client (no widgets-native) asking for a native widget's doc gets the "needs a newer Crundi" page,
 *     never an error.
 *
 * To make the record again from that code (only when the 6a server changes on purpose):
 *   check out 9d085734's src/widget-*.js, src/widget-runtime/, src/client-version.js and src/mcp-tools.js
 *   over these, run `node --no-warnings scripts/test-widgets-native-off.mjs --record`, then restore them.
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath as toPath } from 'node:url';

const PASS = (() => { const i = process.argv.indexOf('--pass'); return i > 0 ? process.argv[i + 1] : ''; })();
if (!PASS && !process.argv.includes('--record')) {
  // Both passes, one process each; this one only reports.
  let bad = 0;
  for (const pass of ['off', 'on']) {
    console.log(`\n── pass ${pass}: native widgets switched ${pass} ──`);
    const r = spawnSync(process.execPath, ['--no-warnings', toPath(import.meta.url), '--pass', pass], { stdio: 'inherit' });
    if (r.status !== 0) bad++;
  }
  console.log(bad ? `\n${bad} pass(es) failed` : '\nBoth passes passed: before 6b with the switch off, the same plus named additions with it on.');
  process.exit(bad ? 1 : 0);
}

import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { Readable, PassThrough } from 'node:stream';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const RECORD = process.argv.includes('--record');
const GOLDEN = join(root, 'scripts', 'fixtures', 'widgets-before-6b.json');
const tmp = mkdtempSync(join(tmpdir(), 'crundi-native-off-'));
process.env.HOME = tmp;
process.env.USERPROFILE = tmp;
process.env.CRUNDI_DATA_DIR = join(tmp, 'data');
process.env.DATA_DIR = join(tmp, 'data');
process.env.PROJECTS_DIR = join(tmp, 'projects');
process.env.DOTENV_PATH = join(tmp, 'env');
const proj = join(tmp, 'projects', 'demo');
mkdirSync(proj, { recursive: true });
mkdirSync(process.env.DATA_DIR, { recursive: true });
writeFileSync(process.env.DOTENV_PATH, '');
const normText = (s) => String(s).replace(/\r\n/g, '\n');

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (err) { failed++; console.log('  FAIL ' + name + '\n       ' + String(err && err.stack || err).split('\n').slice(0, 8).join('\n       ')); }
}

// The switch, when this code has one (the code from before 6b has none: --record runs there).
let flag = null;
try { flag = await import('../src/widget-native-flag.js'); } catch { flag = null; }
if (!RECORD) {
  assert.ok(flag, 'src/widget-native-flag.js is there');
  assert.equal(flag.NATIVE_WIDGETS, true, 'native widgets are on as shipped');
  if (PASS === 'off') flag.setNativeWidgetsForTests(false);
}

const store = await import('../src/widget-store.js');
const { createWidgetApi } = await import('../src/widget-api.js');
const { describeRender } = await import('../src/widget-render.js');
const cv = await import('../src/client-version.js');
const mcpTools = await import('../src/mcp-tools.js');

const A = 'demo';
// What the server tells the pages (broadcast 'widget'), in two lists. `told`: what a call says as part of its own work
// (widget_open's list, widget_set_data's data, a rollback's doc, a store push...): the same on every run. `timed`:
// what a timer says when it fires, which depends on the machine's load, so it is kept out of the record:
//   - 'data' from a source change: one ping per source every 250 ms at most (widget-api.js onChange's debounce, fed
//     by the file watcher and the polls of widget-sources.js), so a busy machine gives one ping or two, early or late;
//   - 'doc' from the hot reload: the source folder's watcher syncs 250 ms after a change on disk (watchDoc's kick), so
//     whether it or widget_get's own sync says 'doc' first, and whether the watcher fires at all, is timing.
// A kind is in `told` whenever a call makes it directly: 'data' and 'doc' both are, so a real change to what a route
// or tool tells still shows. Which list a broadcast lands in is decided by where it runs: inside a timer's callback
// (setTimeout or setInterval, wrapped here before the server's modules run) it is timed.
const told = [];
const timed = [];
let inTimer = 0;
for (const name of ['setTimeout', 'setInterval']) {
  const real = globalThis[name];
  globalThis[name] = function (fn, ms, ...args) {
    if (typeof fn !== 'function') return real(fn, ms, ...args);
    return real(function () { inTimer++; try { return fn.apply(this, args); } finally { inTimer--; } }, ms);
  };
}
const sent = [];
const tools = [];
const claudeUi = { has: () => true, sendMessage: async (chat, text) => { sent.push({ chat, text }); return { ok: true }; } };
const api = createWidgetApi({ broadcast: (e, d) => (inTimer ? timed : told).push(d), claudeUi, baseUrl: () => 'http://127.0.0.1:1', callTool: async (name, args) => { tools.push({ name, args }); return { ok: true }; } });

async function http(method, path, { query = {}, body = null, headers = {} } = {}) {
  const raw = body === null ? '' : (typeof body === 'string' ? body : JSON.stringify(body));
  const req = Readable.from(raw ? [Buffer.from(raw)] : []);
  req.method = method; req.headers = headers;
  const res = new PassThrough();
  const out = { status: 200, headers: {}, body: null };
  const chunks = [];
  res.on('data', (c) => chunks.push(c));
  const finished = new Promise((r) => res.on('end', r));
  let viaJson = false;
  res.writeHead = (st, h) => { out.status = st; out.headers = h || {}; return res; };
  res.setHeader = (k, v) => { out.headers[k] = v; };
  const readBody = (rq) => new Promise((resolve) => { let b = ''; rq.on('data', (c) => { b += c; }); rq.on('end', () => resolve(b)); });
  const handled = await api.handleHttp(req, res, new URL('http://x' + path + '?' + new URLSearchParams(query)), path, {
    json: (_res, b, st = 200) => { viaJson = true; out.status = st; out.body = b; res.end(); }, readBody,
  });
  if (handled === false) { out.status = 'unhandled'; return out; }
  if (!viaJson && !res.writableEnded) await new Promise((r) => res.on('finish', r));
  await finished;
  if (!viaJson) out.body = { bytes: Buffer.concat(chunks).length };
  return out;
}

/** Comparable: the temp folder named <tmp>, times and ages out, an HTML document as its size class only. */
function norm(v, key = '') {
  if (v === null || v === undefined) return v === undefined ? '<undefined>' : null;
  if (typeof v === 'string') {
    if (key === 'html') return '<html>';
    // (A command's output ends in \r\n on Windows; a path there has backslashes.)
    let s = v.split(tmp).join('<tmp>').replace(/\r\n/g, '\n').replace(/\\/g, '/');
    s = s.replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z/g, '<time>');
    // An upload's name starts with when it came (files/<ms>-a.png); the record, from before 6b, has none.
    s = s.replace(/(files\/)\d{12,}-/g, '$1<num>-');
    return s;
  }
  if (typeof v === 'number') return /(^|[a-z])(at|At|time|Time|ms|mtime|stamp|seenAt)$/.test(key) || v > 1e12 ? '<num>' : v;
  if (Array.isArray(v)) return v.map((x) => norm(x, key));
  if (typeof v === 'object') {
    const o = {};
    for (const k of Object.keys(v).sort()) o[k] = norm(v[k], k);
    return o;
  }
  return v;
}

const rec = {};
const put = (name, v) => { rec[name] = norm(v); };

const HTML = '<div data-chip><span id="v">0</span></div><script>crundi.onData(function (d) { document.getElementById("v").textContent = JSON.stringify(d); });</script>';
const MANIFEST = {
  title: 'Board', icon: 'grid', slot: 'cell',
  sources: { task: { kind: 'push' }, notes: { kind: 'file', path: 'notes.json' } },
  meta: { source: 'task', path: 'done', format: 'count' },
  allow: ['prompt'],
  actions: {
    run: { kind: 'command', run: 'echo hi' },
    ask: { kind: 'prompt', text: 'Look at {{what}}' },
    note: { kind: 'event' },
    save: { kind: 'file', path: './notes.jsonl', write: 'append-line', line: '{{text}}' },
    insert: { kind: 'sqlite', path: 'data/app.db', sql: 'insert into t(v) values (:v)' },
  },
};

await (async function scenario() {
  writeFileSync(join(proj, 'notes.json'), JSON.stringify({ n: 1 }));
  put('guide.length>0', (await api.handleMcp('widget_guide', {})).content[0].text.length > 0);
  put('open board', await api.handleMcp('widget_open', { alias: A, id: 'board', sessionId: 'chat-1', html: HTML, manifest: MANIFEST, fixtures: { empty: { task: null }, full: { task: { done: 3 } } }, data: { task: { done: 1 } }, chip: { source: 'task', path: 'done', label: 'Done', tone: { path: 'state', map: { passed: 'ok' }, else: 'warn' } } }));
  put('open plain', await api.handleMcp('widget_open', { alias: A, id: 'plain', slot: 'chip', html: '<p>hi</p>', manifest: { title: 'Plain' } }));
  put('open bare', await api.handleMcp('widget_open', { alias: A, id: 'bare' }));
  put('open complex view', await api.handleMcp('widget_open', { alias: A, id: 'cx', html: '<p>x</p>', manifest: { title: 'Cx', complex: true, view: { type: 'text', text: 'x' } } }));
  put('open bad id', await api.handleMcp('widget_open', { alias: A, id: 'Bad Id' }));
  put('list', await api.handleMcp('widget_list', { alias: A }));
  put('set value', await api.handleMcp('widget_set_data', { alias: A, id: 'board', source: 'task', value: { done: 2, state: 'passed' } }));
  put('set merge', await api.handleMcp('widget_set_data', { alias: A, id: 'board', source: 'task', merge: { extra: 1 } }));
  put('set append', await api.handleMcp('widget_set_data', { alias: A, id: 'board', source: 'log', append: [1, 2], max: 5 }));
  put('set store only', await api.handleMcp('widget_set_data', { alias: A, id: 'board', store: { qty: 3 } }));
  put('set store and value', await api.handleMcp('widget_set_data', { alias: A, id: 'board', source: 'task', value: { done: 4 }, store: { qty: 5 } }));
  put('set nothing', await api.handleMcp('widget_set_data', { alias: A, id: 'board' }));
  put('get board', await api.handleMcp('widget_get', { alias: A, id: 'board' }));
  put('get plain', await api.handleMcp('widget_get', { alias: A, id: 'plain' }));
  put('get missing', await api.handleMcp('widget_get', { alias: A, id: 'nope' }));

  put('GET /api/widgets', await http('GET', '/api/widgets', { query: { project: A } }));
  put('GET doc board', await http('GET', '/api/widgets/doc', { query: { project: A, id: 'board' } }));
  put('GET doc board chip', await http('GET', '/api/widgets/doc', { query: { project: A, id: 'board', chip: '1' } }));
  put('GET doc cx', await http('GET', '/api/widgets/doc', { query: { project: A, id: 'cx' } }));
  put('GET doc missing', await http('GET', '/api/widgets/doc', { query: { project: A, id: 'nope' } }));
  put('GET data', await http('GET', '/api/widgets/data', { query: { project: A, id: 'board' } }));
  put('POST watch', await http('POST', '/api/widgets/watch', { body: { project: A, ids: ['board'] } }));
  put('POST grant', await http('POST', '/api/widgets/grant', { body: { project: A, id: 'board', hash: 'x' } }));
  put('get board after grant try', await api.handleMcp('widget_get', { alias: A, id: 'board' }));
  put('call action note', await http('POST', '/api/widgets/call', { body: { project: A, id: 'board', op: 'action', args: { name: 'note', params: { a: 1 } } } }));
  put('call action save', await http('POST', '/api/widgets/call', { body: { project: A, id: 'board', op: 'action', args: { name: 'save', params: { text: 'x' } } } }));
  put('call action insert', await http('POST', '/api/widgets/call', { body: { project: A, id: 'board', op: 'action', args: { name: 'insert', params: { v: 1 } } } }));
  put('call prompt attach', await http('POST', '/api/widgets/call', { body: { project: A, id: 'board', op: 'prompt', args: { text: 'see', attach: ['files/a.png'] } } }));
  put('call store set', await http('POST', '/api/widgets/call', { body: { project: A, id: 'board', op: 'store.set', args: { key: 'k', value: 'files/x.png' } } }));
  put('call emit', await http('POST', '/api/widgets/call', { body: { project: A, id: 'board', op: 'emit', args: { name: 'clicked', payload: { n: 1 } } } }));
  // Approved (with the hash the doc gave): the actions and the prompt now run, or are refused for what they are.
  const hash = (await http('GET', '/api/widgets/doc', { query: { project: A, id: 'board' } })).body.grant.hash;
  put('POST grant ok', await http('POST', '/api/widgets/grant', { body: { project: A, id: 'board', hash } }));
  put('granted action run', await http('POST', '/api/widgets/call', { body: { project: A, id: 'board', op: 'action', args: { name: 'run' } } }));
  put('granted action save', await http('POST', '/api/widgets/call', { body: { project: A, id: 'board', op: 'action', args: { name: 'save', params: { text: 'x' } } } }));
  put('granted action insert', await http('POST', '/api/widgets/call', { body: { project: A, id: 'board', op: 'action', args: { name: 'insert', params: { v: 1 } } } }));
  put('granted prompt attach', await http('POST', '/api/widgets/call', { body: { project: A, id: 'board', op: 'prompt', args: { text: 'see', attach: ['files/a.png'] } } }));
  put('granted action ask', await http('POST', '/api/widgets/call', { body: { project: A, id: 'board', op: 'action', args: { name: 'ask', params: { what: 'it' } } } }));
  put('notes.jsonl written', existsSync(join(store.sourceDir(A, 'board'), 'notes.jsonl')));
  put('POST user', await http('POST', '/api/widgets/user', { body: { project: A, id: 'board', collapsed: true } }));
  put('POST fault', await http('POST', '/api/widgets/fault', { body: { project: A, id: 'board', message: 'boom' } }));
  put('GET versions', await http('GET', '/api/widgets/versions', { query: { project: A, id: 'board' } }));
  put('GET renders', await http('GET', '/api/widgets/renders', { query: { project: A, id: 'board' } }));
  put('GET render-image', await http('GET', '/api/widgets/render-image', { query: { project: A, id: 'board', name: 'cell--live.png' } }));
  put('POST upload', await http('POST', '/api/widgets/upload', { body: { project: A, id: 'board', name: 'a.png', mime: 'image/png', data: Buffer.from('png').toString('base64') } }));
  put('GET file', await http('GET', '/api/widgets/file', { query: { project: A, id: 'board', path: 'notes.json' } }));
  put('HEAD file', await http('HEAD', '/api/widgets/file', { query: { project: A, id: 'board', path: 'notes.json' } }));
  put('get board events', await api.handleMcp('widget_get', { alias: A, id: 'board' }));

  // A source edited on disk, then picked up (the hot reload's sync).
  writeFileSync(join(store.sourceDir(A, 'board'), 'index.html'), HTML + '<p>v2</p>');
  put('get board after edit', await api.handleMcp('widget_get', { alias: A, id: 'board' }));
  put('rollback', await api.handleMcp('widget_rollback', { alias: A, id: 'board', version: 1 }));
  put('POST rollback', await http('POST', '/api/widgets/rollback', { body: { project: A, id: 'board', version: 1 } }));
  put('scope', await api.handleMcp('widget_scope', { alias: A, id: 'plain', scope: 'global' }));
  put('POST scope', await http('POST', '/api/widgets/scope', { body: { project: A, id: 'plain', scope: 'project' } }));
  put('close', await api.handleMcp('widget_close', { alias: A, id: 'bare' }));
  put('POST delete', await http('POST', '/api/widgets/delete', { body: { project: A, id: 'bare' } }));
  put('close remove', await api.handleMcp('widget_close', { alias: A, id: 'cx', remove: true }));
  put('list end', await api.handleMcp('widget_list', { alias: A }));
  put('privileged', store.privileged(A, MANIFEST, 'board'));
  put('describeRender', describeRender({ shots: [{ frame: 'cell', state: 'live', width: 480, height: 320, label: 'A pane', faults: [], lint: { issues: [], metrics: {} }, console: [], ready: true }], problems: ['p1'] }));
  put('prompts sent', sent);
  put('tools called', tools);
  put('capabilities', (cv.serverCapabilities ? cv.serverCapabilities() : [...cv.CAPABILITIES]).filter((c) => /widget/.test(c)));
  put('handshake caps', cv.handshake({ headers: {}, url: '/' }, '1.0.0').server.capabilities.filter((c) => /widget/.test(c)));
  const listed = mcpTools.listedTools({ inChat: true }).filter((t) => /^widget_/.test(t.name));
  put('widget tools told', listed.map((t) => ({ name: t.name, description: t.description, properties: Object.keys((t.inputSchema && t.inputSchema.properties) || {}), manifestText: t.inputSchema && t.inputSchema.properties && t.inputSchema.properties.manifest ? t.inputSchema.properties.manifest.description : null })));
})();

// The told kinds, once the scenario has gone quiet: nothing new for 400 ms (3 s at most), so a call's own broadcast
// that lands a moment after its answer is in. Compared as a sorted list (a multiset): which kinds, how many of each.
{
  const kindOf = (d) => (d && (d.kind || d.type || d.what)) || typeof d;
  const end = Date.now() + 3000;
  let n = -1;
  while (Date.now() < end && n !== told.length) { n = told.length; await new Promise((r) => setTimeout(r, 400)); }
  put('told kinds, sorted (timed ones out)', told.map(kindOf).sort());
}

if (RECORD) {
  writeFileSync(GOLDEN, JSON.stringify(rec, null, 1) + '\n');
  console.log('Recorded ' + Object.keys(rec).length + ' answers to ' + GOLDEN);
  api.stop();
  rmSync(tmp, { recursive: true, force: true });
  process.exit(0);
}

const golden = JSON.parse(normText(readFileSync(GOLDEN, 'utf8')));
const clone = (v) => JSON.parse(JSON.stringify(v));

// ─── What switching native widgets on adds, by name (pass "on") ───
// Fields 6b adds to answers that had none: taken out of an answer only where the record has no such field, and only
// when they hold what 6b puts there. Everything else in the answer must equal the record.
const ON_ADDS = {
  kind: { why: "a widget's kind: 'complex' for one in HTML (all of this scenario's), 'native' for one with a view", ok: (v) => v === 'complex' },
  store: { why: "widget_get shows the widget's own saved keys (what a native widget's inputs save)", ok: (v) => !!v && typeof v === 'object' && !Array.isArray(v) },
  files: { why: 'widget_get lists what the person captured or uploaded, each with its full path', ok: (v) => Array.isArray(v) && v.every((f) => /^files\/<num>-/.test(f.ref) && f.path.startsWith('<tmp>/')) },
  storeSet: { why: 'widget_set_data names the store keys it set', ok: (v) => Array.isArray(v) && v.every((k) => typeof k === 'string') },
};
function stripAdds(r, g, where) {
  if (Array.isArray(r) && Array.isArray(g)) return r.map((x, i) => stripAdds(x, g[i], where + '.' + i));
  if (!r || !g || typeof r !== 'object' || typeof g !== 'object' || Array.isArray(r) || Array.isArray(g)) return r;
  const o = {};
  for (const k of Object.keys(r)) {
    if (!(k in g) && ON_ADDS[k]) { assert.ok(ON_ADDS[k].ok(r[k]), `${where}.${k} is not what 6b adds there: ${JSON.stringify(r[k])}`); continue; }
    o[k] = stripAdds(r[k], g[k], where + '.' + k);
  }
  return o;
}
// The approval now names the write actions 6b brings (file and sqlite were unknown kinds before 6b, so not listed).
const WRITES = [
  { detail: 'data/app.db: insert into t(v) values (:v)', name: 'insert', what: 'action: write to a database' },
  { detail: './notes.jsonl (append-line)', name: 'save', what: 'action: write a file' },
];
function takeWrites(items) {
  const isWrite = (x) => /^action: write /.test(x.what);
  assert.deepEqual(items.filter(isWrite).sort((a, b) => a.name.localeCompare(b.name)), WRITES, 'the write actions are listed for approval');
  return items.filter((x) => !isWrite(x));
}
// What the approval line says with native widgets on (UAT 6b F132): each item as a sentence, its detail in mono; a
// file write shows its file. The hash is still made from the words before 6b, so an approved widget stays approved.
const SAID = {
  'Runs a command': 'action: command', 'Sends a message to the chat': 'action: message to the chat', 'Sends any message to the chat': 'send any message to the chat',
};
const WRITES_SAID = [
  { detail: 'data/app.db: insert into t(v) values (:v)', name: 'insert', what: 'Writes to a database' },
  { detail: './notes.jsonl', name: 'save', what: 'Writes to a file' },
];
const approval = (at, { hash = false } = {}) => ({
  why: 'the approval says each item as a sentence (F132) and lists the write actions 6b adds (save writes a file, insert a database)' + (hash ? ', so its hash changes' : ''),
  back: (r, g) => {
    const o = clone(r); const h = at(o);
    const isWrite = (x) => /^Writes to /.test(x.what);
    assert.deepEqual(h.items.filter(isWrite).sort((a, b) => a.name.localeCompare(b.name)), WRITES_SAID, 'the write actions are listed for approval');
    h.items = h.items.filter((x) => !isWrite(x)).map((x) => { assert.ok(SAID[x.what], 'a sentence: ' + x.what); return { ...x, what: SAID[x.what] }; });
    if (hash) { assert.match(h.hash, /^[0-9a-f]{24}$/); assert.notEqual(h.hash, at(g).hash, 'a list with more in it has another hash'); h.hash = at(g).hash; }
    return o;
  },
});
// An answer 6b changes outright: what it answers now, written out.
const now = (why, expect) => ({ why, back: (r, g) => { assert.deepEqual(r, expect); return g; } });
const withoutOne = (why, item, check = () => {}) => ({
  why, back: (r) => { const i = r.indexOf(item); assert.ok(i >= 0, item + ' is there'); check(r, i); return r.filter((_, j) => j !== i); },
});
const TOOL_WORDS = {
  widget_open: { description: /Build it native first: a widget\.json with a "view" of Crundi's own components/, manifestText: /A "view" makes it native \(Crundi draws it\); "complex": true keeps it HTML/ },
  widget_set_data: { description: /store sets the widget's own saved keys/, properties: 'store' },
  widget_get: { description: /a native widget's lint, what the person entered \(store: every saved key\) and captured \(files:/ },
};
const DOC = { body: { headers: {}, status: 200 } };
const ON_CHANGES = {
  'open board': approval((o) => o.approval),
  'get board': approval((o) => o.approval),
  'get board after grant try': approval((o) => o.approval),
  'GET doc board': approval((o) => o.body.grant, { hash: true }),
  'GET doc board chip': approval((o) => o.body.grant, { hash: true }),
  'privileged': { why: 'privileged() names the write actions 6b adds', back: (r) => takeWrites(r) },
  'set store only': now('a store push is taken (before 6b there was no store to push to)', { ok: true, storeSet: ['qty'] }),
  'set nothing': now('the error names store, the fourth thing widget_set_data takes', { ok: false, error: 'Give one of: value (replace), merge (deep-merge an object; null deletes a key), append (add to an array), store ({ key: value } for the widget\'s own store)' }),
  'GET data': { why: 'the store holds what the pushes set', back: (r) => { const o = clone(r); assert.deepEqual(o.body.store, { qty: 5 }); o.body.store = {}; return o; } },
  'granted action save': now('the file write action 6b adds runs (it was an unknown kind)', { body: { ok: true }, headers: {}, status: 200 }),
  'granted action insert': now('the sqlite write action 6b adds is known; this project has no data/app.db', { body: { ok: false, error: 'No such database: data/app.db' }, headers: {}, status: 200 }),
  'notes.jsonl written': now('the save action wrote it', true),
  'granted prompt attach': now("a prompt's attach (6b) names the widget's own files; one it does not have is refused, not ignored", { body: { ok: false, error: "files/a.png is not one of this widget's files" }, headers: {}, status: 200 }),
  'prompts sent': { why: 'so only the action\'s prompt is sent, not the refused one', back: (r, g) => { assert.deepEqual(r, g.filter((p) => p.text !== 'see')); return g; } },
  'POST upload': { why: 'the upload route (captures and picked files) is there', back: (r, g) => {
    assert.equal(r.status, 200); assert.equal(r.body.ok, true);
    assert.deepEqual({ ...r.body.file, path: r.body.file.path.replace(/[^/]+$/, '') }, { at: '<num>', mime: 'image/png', name: 'a.png', path: '<tmp>/data/widgets/demo/board/files/', ref: 'files/<num>-a.png', size: 3 });
    assert.equal(r.body.file.path, '<tmp>/data/widgets/demo/board/' + r.body.file.ref);
    return g;
  } },
  ...Object.fromEntries([['GET file', 7], ['HEAD file', 0]].map(([k, bytes]) => [k, now('the file route is there: the widget folder\'s notes.json, as an attachment that never runs as the page', {
    body: { bytes }, status: 200, headers: {
      'Accept-Ranges': 'bytes', 'Cache-Control': 'private, no-cache', 'Content-Disposition': "attachment; filename=\"notes.json\"; filename*=UTF-8''notes.json", 'Content-Length': 7,
      'Content-Security-Policy': "default-src 'none'; img-src data:; media-src 'self'; style-src 'unsafe-inline'; sandbox", 'Content-Type': 'application/octet-stream', 'X-Content-Type-Options': 'nosniff',
    },
  })])),
  'capabilities': withoutOne('the capability widgets-native, named after widget-meta', 'widgets-native', (r, i) => assert.ok(r.indexOf('widget-meta') >= 0 && r.indexOf('widget-meta') < i)),
  'handshake caps': withoutOne('the handshake names widgets-native, after widget-meta', 'widgets-native', (r, i) => assert.ok(r.indexOf('widget-meta') >= 0 && r.indexOf('widget-meta') < i)),
  'widget tools told': { why: 'the native tool words: widget_open says native first, widget_set_data takes store, widget_get tells lint, store and files', back: (r, g) => {
    assert.deepEqual(r.map((t) => t.name), g.map((t) => t.name), 'the same tools');
    return r.map((t, i) => {
      const w = TOOL_WORDS[t.name]; const was = g[i];
      if (!w) return t;
      const o = { ...t };
      for (const f of ['description', 'manifestText']) if (w[f]) { assert.match(t[f], w[f], t.name + ' ' + f); o[f] = was[f]; }
      if (w.properties) { assert.deepEqual(t.properties, [...was.properties, w.properties], t.name + ' properties'); o.properties = was.properties; }
      return o;
    });
  } },
  'told kinds, sorted (timed ones out)': { why: 'the two store pushes each tell the page (a store kind)', back: (r) => {
    const o = [...r];
    for (let n = 0; n < 2; n++) { const i = o.indexOf('store'); assert.ok(i >= 0, 'a store kind for each push'); o.splice(i, 1); }
    return o;
  } },
};

if (PASS === 'off') {
  console.log('native widgets switched off: as before 6b, exactly');
  for (const k of Object.keys(golden)) await test('the same as before 6b: ' + k, () => { assert.deepEqual(rec[k], golden[k]); });
} else {
  console.log('native widgets on: as before 6b, apart from the additions named in ON_ADDS and ON_CHANGES');
  for (const k of Object.keys(golden)) {
    const c = ON_CHANGES[k];
    await test((c ? 'before 6b, plus ' + c.why : 'the same as before 6b') + ': ' + k, () => {
      const r = c ? c.back(rec[k], golden[k]) : rec[k];
      assert.deepEqual(stripAdds(r, golden[k], k), golden[k]);
    });
  }
  await test('every named change is in the scenario', () => { assert.deepEqual(Object.keys(ON_CHANGES).filter((k) => !(k in golden)), []); });
}
await test('the scenario has nothing the record does not', () => { assert.deepEqual(Object.keys(rec).filter((k) => !(k in golden)), []); });

const VIEW = { title: 'Native', sources: { demo: { kind: 'push' } }, view: { type: 'text', text: 'hi' } };

if (PASS === 'off') {
  await test('widget_guide is GUIDE.md alone, with no native text', async () => {
    const g = normText((await api.handleMcp('widget_guide', {})).content[0].text);
    assert.ok(!/native/i.test(g), 'not a word of native widgets: ' + (g.match(/.*native.*/i) || [''])[0]);
    assert.ok(!/<!--(native:|html:|\/)-->/.test(g), 'no switch markers left');
    assert.ok(g.startsWith('# Building a Crundi widget\n\nA widget is a small live UI'), 'the guide of before 6b');
    assert.match(g, /^2\. Write `index\.html` and `widget\.json` there with your normal file tools\. Saving hot-reloads the widget\.$/m);
  });

  await test('no capability widgets-native while off; named after widget-meta when on', () => {
    assert.ok(!cv.CAPABILITIES.includes('widgets-native'));
    assert.ok(!cv.serverCapabilities().includes('widgets-native'));
    flag.setNativeWidgetsForTests(true);
    try {
      const on = cv.handshake({ headers: {}, url: '/' }, '1.0.0').server.capabilities;
      assert.ok(on.indexOf('widgets-native') > on.indexOf('widget-meta') && on.indexOf('widget-meta') >= 0);
      const t = mcpTools.listedTools({ inChat: true }).find((x) => x.name === 'widget_open');
      assert.match(t.description, /native first/);
      assert.ok(mcpTools.listedTools({ inChat: true }).find((x) => x.name === 'widget_set_data').inputSchema.properties.store);
    } finally { flag.setNativeWidgetsForTests(false); }
    const t = mcpTools.listedTools({ inChat: true }).find((x) => x.name === 'widget_open');
    assert.doesNotMatch(t.description, /native/i);
  });

  await test('widget_open refuses a manifest with a view, given or on disk, and writes nothing', async () => {
    const r = await api.handleMcp('widget_open', { alias: A, id: 'nat', manifest: VIEW });
    assert.deepEqual(r, { ok: false, error: 'Native widgets are not switched on in this server yet' });
    assert.equal(store.get(A, 'nat'), null);
    assert.ok(!existsSync(join(store.sourceDir(A, 'nat'), 'widget.json')));
    mkdirSync(store.sourceDir(A, 'nat2'), { recursive: true });
    writeFileSync(join(store.sourceDir(A, 'nat2'), 'widget.json'), JSON.stringify(VIEW));
    assert.equal((await api.handleMcp('widget_open', { alias: A, id: 'nat2' })).error, 'Native widgets are not switched on in this server yet');
    assert.equal(store.get(A, 'nat2'), null);
    assert.equal((await api.handleMcp('widget_open', { alias: A, id: 'nat3', manifest: JSON.stringify(VIEW) })).error, 'Native widgets are not switched on in this server yet');
  });

  await test('a view written over a widget of today: the sync says so as a fault, and the doc answers 404 not supported', async () => {
    writeFileSync(join(store.sourceDir(A, 'board'), 'widget.json'), JSON.stringify({ ...MANIFEST, view: { type: 'text', text: 'hi' } }));
    const g = await api.handleMcp('widget_get', { alias: A, id: 'board' });
    assert.ok(g.faults.some((f) => f.message === 'Native widgets are not switched on in this server yet' && f.where === 'widget.json'), JSON.stringify(g.faults));
    assert.equal(g.kind, undefined); assert.equal(g.lint, undefined);
    const d = await http('GET', '/api/widgets/doc', { query: { project: A, id: 'board' } });
    assert.equal(d.status, 404); assert.deepEqual(d.body, { ok: false, error: 'not supported' });
    const l = await http('GET', '/api/widgets', { query: { project: A } });
    assert.ok(l.body.widgets.every((w) => !('kind' in w)), 'no kind in the list');
  });

  await test('upload and file answer the 404 of an unknown route, as before 6b, whatever is asked', async () => {
    for (const [m, p, o] of [['POST', '/api/widgets/upload', { body: { project: A, id: 'board', name: 'a.png', data: 'eA==' } }], ['POST', '/api/widgets/upload', { body: 'not json' }], ['GET', '/api/widgets/file', { query: { project: A, id: 'board', path: 'files/a.png' } }], ['HEAD', '/api/widgets/file', { query: { project: A, id: 'nope', path: './x' } }]]) {
      const r = await http(m, p, o);
      assert.equal(r.status, 404, m + ' ' + p); assert.deepEqual(r.body, { ok: false, error: 'Not found' });
    }
    assert.ok(!existsSync(store.filesDirOf(A, 'board')), 'no files/ folder made');
  });
} else {
  await test('widget_guide is GUIDE.md, then GUIDE-native.md', async () => {
    const g = normText((await api.handleMcp('widget_guide', {})).content[0].text);
    assert.ok(g.startsWith('# Building a Crundi widget\n\nBuild native widgets first (below); write HTML only when the widget needs script.\n\n'), 'native first, at the top');
    assert.ok(g.indexOf('# Native widgets') > g.indexOf('## Files'), 'the native guide after the HTML one');
    assert.ok(!/<!--(native:|html:|\/)-->/.test(g), 'no switch markers left');
    assert.ok(!existsSync(join(root, 'src', 'widget-runtime', 'native-guide-pending.md')), 'the held texts are in, their file gone');
  });

  // A client from before 6b does not know widgets-native: it reads `html` from the doc and shows it in its frame.
  // For a native widget that html is the "needs a newer Crundi" page; the answer is never an error.
  await test('an old client asking for a native widget\'s doc gets the "needs a newer Crundi" page, never an error', async () => {
    const o = await api.handleMcp('widget_open', { alias: A, id: 'nat', manifest: VIEW, data: { demo: 1 } });
    assert.equal(o.ok, true, JSON.stringify(o)); assert.equal(o.kind, 'native');
    for (const chip of [false, true]) {
      const d = await http('GET', '/api/widgets/doc', { query: { project: A, id: 'nat', ...(chip ? { chip: '1' } : {}) } });
      assert.equal(d.status, 200); assert.equal(d.body.ok, true); assert.equal(d.body.error, undefined, 'no error');
      assert.equal(typeof d.body.html, 'string');
      assert.ok(d.body.html.includes('Update Crundi'), 'the update face');
      assert.equal(d.body.html.includes('This widget needs a newer Crundi'), !chip, chip ? 'a chip shows the face alone' : 'the pane says why');
      assert.ok(!d.body.html.includes('crundi.onData'), 'none of the widget is in it');
      // What an old client reads of it is what it always read; the native fields are extra.
      for (const k of ['rev', 'widget', 'problems', 'grant', 'actions']) assert.ok(k in d.body, k);
      assert.equal(d.body.kind, 'native'); assert.ok(d.body.view);
    }
    const l = await http('GET', '/api/widgets', { query: { project: A } });
    assert.equal(l.status, 200); assert.equal(l.body.widgets.find((w) => w.id === 'nat').kind, 'native');
  });
}

api.stop();
rmSync(tmp, { recursive: true, force: true });
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
