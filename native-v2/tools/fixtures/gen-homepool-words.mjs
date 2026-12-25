// Makes scripts/fixtures/homepool-words.json from the web's own words of the Homepool tab (app/vendor/crundi-homepool.js):
// its pure parts (bytes, stamp, localValue, plural, exitOf, nodeState, poolWhy, overCap, logWords, answeredWhere,
// chatName, plainOf) and the tab's netName, named, whoOf and whoLine, whose text is copied out of mount() as it is.
// All are reached by a line put before the file's last "})();", in a node vm only. Each zone is a run of its own: the
// script starts itself again with TZ set and Date.now fixed at NOW (local); both runs must give the same words. A time
// in an input is { "$local": "YYYY-MM-DD HH:MM" } (ms there) or { "$iso": … } (that time as ISO, UTC). From the
// repository root:
//   node native-v2/tools/fixtures/gen-homepool-words.mjs
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const ZONES = ['UTC', 'Asia/Kolkata'];
const NOW = '2026-12-23 10:00';
const L = (s) => ({ $local: s });
const ISO = (s) => ({ $iso: s });
// The lists logWords, netName, named, whoOf and whoLine read (the tab's GET /api/homepool answer, cut down).
const DATA = {
  networks: [{ id: 'server', name: 'The server' }, { id: 'home', name: 'Home Wi-Fi' }, { id: 'office', name: 'Office' }, { id: 'bare' }],
  nodes: [{ id: 'n1', name: 'Living room PC' }, { id: 'n2', name: 'Phone' }, { id: 'n3' }],
  keys: [{ id: 'k1', name: 'Read the posts' }, { id: 'k2', name: 'scraper' }],
};

const C = (fn, name, input) => ({ fn, name, input });
const log = (name, e) => C('logWords', name, { e });
const CASES = [
  C('bytes', 'nothing', { b: null }), C('bytes', 'zero', { b: 0 }), C('bytes', 'bytes', { b: 412 }),
  C('bytes', 'a fraction rounds', { b: 1.5 }), C('bytes', 'a half goes up', { b: 2.5 }),
  C('bytes', 'just under 1 KB rounds to 1024 B', { b: 1023.6 }), C('bytes', 'below zero is 0', { b: -5 }),
  C('bytes', '1 KB, no .0', { b: 1024 }), C('bytes', 'one decimal', { b: 3174 }), C('bytes', '99.96 KB is 100 KB', { b: 102359 }),
  C('bytes', 'whole from 100', { b: 102400 }), C('bytes', 'just under 1 MB is 1024 KB', { b: 1048575 }),
  C('bytes', 'MB', { b: 859832320 }), C('bytes', 'GB', { b: 15247133491 }), C('bytes', 'TB', { b: 3.5 * 1024 ** 4 }),
  C('bytes', 'past TB stays TB', { b: 5000 * 1024 ** 4 }), C('bytes', 'a number as text', { b: '2048' }), C('bytes', 'not a number', { b: 'lots' }),

  C('stamp', 'nothing', { t: null }), C('stamp', 'zero', { t: 0 }), C('stamp', 'empty', { t: '' }),
  C('stamp', 'today', { t: L('2026-12-23 14:05') }), C('stamp', 'today at 00:00', { t: L('2026-12-23 00:00') }),
  C('stamp', 'today as ISO', { t: ISO('2026-12-23 08:07') }), C('stamp', 'yesterday at 23:59', { t: L('2026-12-22 23:59') }),
  C('stamp', 'this year', { t: L('2026-03-07 08:00') }), C('stamp', 'another year', { t: L('2025-12-24 14:05') }),
  C('stamp', 'a later day', { t: L('2026-12-24 00:00') }), C('stamp', 'not a time', { t: 'soon' }),

  C('localValue', 'nothing', { ms: null }), C('localValue', 'zero', { ms: 0 }), C('localValue', 'a time', { ms: L('2026-01-05 07:03') }),
  C('localValue', 'ISO', { ms: ISO('2027-11-30 23:59') }), C('localValue', 'not a time', { ms: 'soon' }),

  C('plural', 'one', { n: 1, one: 'slot' }), C('plural', 'none', { n: 0, one: 'slot' }), C('plural', 'many', { n: 3, one: 'connection' }),
  C('plural', 'its own many', { n: 2, one: 'child', many: 'children' }), C('plural', 'one with its own many', { n: 1, one: 'child', many: 'children' }),
  C('plural', 'a fraction', { n: 1.5, one: 'slot' }),

  C('exitOf', 'switched off', { k: { enabled: false, refusal: 'expired', status: { egressAvailable: true } } }),
  C('exitOf', 'refused', { k: { refusal: 'expired', status: { egressAvailable: true } } }),
  C('exitOf', 'using the server', { k: { enabled: true, status: { fallbackInUse: true, egressAvailable: true } } }),
  C('exitOf', 'up', { k: { status: { egressAvailable: true } } }),
  C('exitOf', 'none, with the status\'s why', { k: { status: { refusal: 'no node is up' } } }),
  C('exitOf', 'none', { k: { status: {} } }), C('exitOf', 'no status', { k: {} }), C('exitOf', 'a status that is not an object', { k: { status: 'up' } }),
  C('exitOf', 'enabled null is not off', { k: { enabled: null, status: { egressAvailable: true } } }),

  C('nodeState', 'switched off', { n: { enabled: false, up: true } }),
  C('nodeState', 'paused with why', { n: { up: true, paused: true, info: { pauseReason: 'on mobile data' } } }),
  C('nodeState', 'paused', { n: { up: true, paused: true } }),
  C('nodeState', 'connected', { n: { up: true, enabled: true } }),
  C('nodeState', 'paused but not up is offline', { n: { paused: true, lastSeenAt: L('2026-12-23 09:12') } }),
  C('nodeState', 'offline, seen today', { n: { up: false, lastSeenAt: L('2026-12-23 09:12') } }),
  C('nodeState', 'offline, seen another day', { n: { lastSeenAt: ISO('2026-11-02 18:40') } }),
  C('nodeState', 'never connected', { n: {} }),

  C('poolWhy', 'nothing', { e: null }), C('poolWhy', 'empty', { e: '' }),
  C('poolWhy', 'refused, with where', { e: 'connect ECONNREFUSED 127.0.0.1:1099' }),
  C('poolWhy', 'refused, spaces and a line before where', { e: 'ECONNREFUSED  \n 10.0.0.2:80 (retrying)' }),
  C('poolWhy', 'refused twice, where on the second', { e: 'ECONNREFUSED; ECONNREFUSED [::1]:1099' }),
  C('poolWhy', 'refused, no where', { e: 'connect ECONNREFUSED' }),
  C('poolWhy', 'ETIMEDOUT', { e: 'connect ETIMEDOUT 1.2.3.4:443' }), C('poolWhy', 'timed out', { e: 'Request Timed Out' }),
  C('poolWhy', 'timeout', { e: 'TIMEOUT after 10s' }), C('poolWhy', 'time out', { e: 'time out' }),
  C('poolWhy', 'ENOTFOUND', { e: 'getaddrinfo ENOTFOUND pool.example' }), C('poolWhy', 'EAI_AGAIN', { e: 'getaddrinfo EAI_AGAIN pool' }),
  C('poolWhy', 'enotfound is not', { e: 'enotfound' }),
  C('poolWhy', 'ECONNRESET', { e: 'read ECONNRESET' }), C('poolWhy', 'socket hang up', { e: 'Socket Hang Up' }),
  C('poolWhy', 'anything else as it is', { e: 'The relay said: bad key' }),

  C('overCap', 'no info', { n: {} }), C('overCap', 'no cap', { n: { info: { mobileCapMb: 0, mobileBytesToday: 5e9 } } }),
  C('overCap', 'under', { n: { info: { mobileCapMb: 100, mobileBytesToday: 104857599 } } }),
  C('overCap', 'at the cap', { n: { info: { mobileCapMb: 100, mobileBytesToday: 104857600 } } }),
  C('overCap', 'over', { n: { info: { mobileCapMb: 1, mobileBytesToday: 2e6 } } }),
  C('overCap', 'numbers as text', { n: { info: { mobileCapMb: '1', mobileBytesToday: '1048576' } } }),
  C('overCap', 'nothing used', { n: { info: { mobileCapMb: 1 } } }), C('overCap', 'a cap that is not a number', { n: { info: { mobileCapMb: 'lots', mobileBytesToday: 1e12 } } }),

  log('network added', { what: 'network-added', network: 'office' }), log('network added, not in the list', { what: 'network-added', network: 'gone' }),
  log('network added, none named', { what: 'network-added' }), log('network renamed', { what: 'network-renamed', network: 'home' }),
  log('network renamed, it has no name', { what: 'network-renamed', network: 'bare' }),
  log('network removed: its id', { what: 'network-removed', network: 'old' }), log('network removed, no id', { what: 'network-removed' }),
  log('node added to a network', { what: 'node-added', node: 'n1', network: 'home' }), log('node added', { what: 'node-added', node: 'n9' }),
  log('node up', { what: 'node-up', node: 'n1' }), log('node up, no node', { what: 'node-up' }), log('node down', { what: 'node-down', node: 'n2' }),
  log('node down, it has no name', { what: 'node-down', node: 'n3' }),
  log('node moved', { what: 'node-moved', node: 'n1', from: 'home', to: 'office' }), log('node moved to none', { what: 'node-moved', node: 'n1', from: 'home' }),
  log('node moved from none', { what: 'node-moved', node: 'n2', to: 'home' }),
  log('node enabled', { what: 'node-enabled', node: 'n1' }), log('node disabled', { what: 'node-disabled', node: 'n1' }),
  log('node key reissued', { what: 'node-key-reissued', node: 'n2' }), log('node removed', { what: 'node-removed', node: 'n7' }),
  log('key added, by, through', { what: 'key-added', key: 'k1', by: 'chat', networks: ['home', 'server', 'gone', ''] }),
  log('key added', { what: 'key-added', key: 'k2', networks: [] }), log('key changed', { what: 'key-changed', key: 'k1' }),
  log('key reissued', { what: 'key-reissued', key: 'k2' }), log('key revoked, gone', { what: 'key-revoked', key: 'k8' }),
  log('browser revoked', { what: 'browser-revoked' }),
  log('request in a project', { what: 'request', project: 'atlas', kind: 'software' }), log('request', { what: 'request' }),
  log('request approved', { what: 'request-approved', key: 'k1' }), log('request approved, no key', { what: 'request-approved' }),
  log('request refused', { what: 'request-refused', key: 'k1' }), log('settings changed', { what: 'settings-changed' }),
  log('refused login', { what: 'refused-login', user: 'bob', from: '203.0.113.9' }), log('refused login, nothing known', { what: 'refused-login' }),
  log('a newer kind, its details', { at: L('2026-12-23 09:00'), what: 'pool-bridge-up', port: 1099, host: 'relay', ok: true, gone: null, list: [1, 2], o: { a: 1 } }),
  log('a newer kind alone', { what: 'quota-reset', at: L('2026-12-23 09:00') }), log('no kind at all', { node: 'n1' }),

  C('answeredWhere', 'in the chat, with when', { r: { status: 'approved', decidedBy: 'chat', decidedAt: L('2026-12-23 09:41') } }),
  C('answeredWhere', 'here, another day', { r: { status: 'refused', decidedBy: 'settings', decidedAt: ISO('2026-12-20 17:00') } }),
  C('answeredWhere', 'in Things waiting on you, no when', { r: { status: 'approved', decidedBy: 'approvals' } }),
  C('answeredWhere', 'an older server: when only', { r: { status: 'approved', decidedAt: L('2025-06-01 08:00') } }),
  C('answeredWhere', 'nothing known', { r: { status: 'approved' } }), C('answeredWhere', 'an unknown place, nothing else', { r: { status: 'refused', decidedBy: 'phone' } }),
  C('answeredWhere', 'any other status reads Refused', { r: { status: 'expired', decidedBy: 'chat' } }),

  C('chatName', 'by its title', { x: { chatTitle: 'Read the posts', chatId: 'abcdef1234' } }),
  C('chatName', 'by its title, bare', { x: { chatTitle: 'Read the posts' }, bare: true }),
  C('chatName', 'a title with marks', { x: { chatTitle: 'Fix <b> & "quotes" \'n\' stuff' } }),
  C('chatName', 'by its id', { x: { chatId: 'abcdef1234567890' } }), C('chatName', 'by its id, bare', { x: { chatId: 'abc' }, bare: true }),
  C('chatName', 'neither', { x: {} }),

  C('plainOf', 'tags go', { html: 'Chat: <b>“Read”</b> in <span class="x">atlas</span>' }),
  C('plainOf', 'the five marks come back', { html: '&amp; &lt; &gt; &quot; &#39;' }),
  C('plainOf', 'twice escaped reads once', { html: '&amp;lt;b&amp;gt;' }),
  C('plainOf', 'a < with no > stays', { html: 'a < b and c<d' }), C('plainOf', 'a tag over lines', { html: 'x<a\nhref="y">z</a>' }),
  C('plainOf', 'empty', { html: '' }),

  C('whoOf', 'a chat in a project', { k: { kind: 'chat', chatTitle: 'Read the posts', project: 'atlas' } }),
  C('whoOf', 'a chat by its id', { k: { kind: 'chat', chatId: '1234567890' } }),
  C('whoOf', 'a project', { k: { kind: 'project', project: 'atlas' } }), C('whoOf', 'a project, none named', { k: { kind: 'project' } }),
  C('whoOf', 'the browser', { k: { kind: 'browser' } }), C('whoOf', 'software, port block', { k: { kind: 'software', portBlock: { from: 20000 } } }),
  C('whoOf', 'software, own login', { k: { kind: 'software' } }),
  C('whoLine', 'a chat in a project', { k: { kind: 'chat', chatTitle: 'Read <the> posts', project: 'a&b' } }),
  C('whoLine', 'a project', { k: { kind: 'project', project: 'atlas' } }), C('whoLine', 'the browser', { k: { kind: 'browser' } }),
  C('whoLine', 'software, port block', { k: { kind: 'software', portBlock: { from: 20000 } } }), C('whoLine', 'software, own login', { k: { kind: 'software' } }),
  C('whoLine', 'a kind it does not know', { k: { kind: 'robot' } }), C('whoLine', 'no kind', { k: {} }),

  C('netName', 'none', { id: '' }), C('netName', 'by name', { id: 'home' }), C('netName', 'not there: its id', { id: 'gone' }),
  C('netName', 'there with no name', { id: 'bare' }),
  C('named', 'a node by name', { list: 'nodes', id: 'n2' }), C('named', 'a key by name', { list: 'keys', id: 'k1' }),
  C('named', 'gone: its id', { list: 'keys', id: 'k9' }), C('named', 'there with no name', { list: 'nodes', id: 'n3' }),
];

function local(s) {
  const [y, mo, d, h, mi] = s.split(/[- :]/).map(Number);
  return new Date(y, mo - 1, d, h, mi).getTime();
}
function localise(v) {
  if (Array.isArray(v)) return v.map(localise);
  if (!v || typeof v !== 'object') return v;
  if ('$local' in v) return local(v.$local);
  if ('$iso' in v) return new Date(local(v.$iso)).toISOString();
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, localise(x)]));
}
// A function of mount() as the file has it: from "function name(" to its closing brace.
function inner(src, name) {
  const at = src.indexOf('    function ' + name + '(');
  if (at < 0) throw new Error('no ' + name);
  let depth = 0;
  for (let i = src.indexOf('{', at); i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(at, i + 1);
  }
  throw new Error('unclosed ' + name);
}

function run() {
  const now = local(NOW);
  Date.now = () => now;
  const window = {};
  const context = vm.createContext({ window, document: { addEventListener() {} }, Date, Math, Number, String, Array, Object, JSON, isFinite });
  const src = readFileSync(path.join(ROOT, 'app/vendor/crundi-homepool.js'), 'utf8'), end = src.lastIndexOf('})();');
  const named = /^ *var named = .*$/m.exec(src)[0];
  const expose = '  window.__hp = { bytes: bytes, stamp: stamp, localValue: localValue, plural: plural, exitOf: exitOf, nodeState: nodeState,'
    + ' poolWhy: poolWhy, overCap: overCap, logWords: logWords, answeredWhere: answeredWhere, chatName: chatName, plainOf: plainOf,\n'
    + '    tab: function (data) {\n    var opts = {};\n    function D() { return data; }\n' + ['nets', 'netName', 'projName', 'whoOf', 'whoLine'].map((n) => inner(src, n)).join('\n') + '\n' + named
    + '\n    return { netName: netName, whoOf: whoOf, whoLine: whoLine, named: named }; } };\n';
  vm.runInContext(src.slice(0, end) + expose + src.slice(end), context, { filename: 'crundi-homepool.js' });
  const H = window.__hp, T = H.tab(DATA);
  return CASES.map(({ fn, input }) => {
    const i = localise(input);
    switch (fn) {
      case 'stamp': return H.stamp(i.t, now);
      case 'localValue': return H.localValue(i.ms);
      case 'plural': return H.plural(i.n, i.one, i.many);
      case 'nodeState': return H.nodeState(i.n, now);
      case 'logWords': return H.logWords(i.e, T.named(DATA.nodes), T.named(DATA.keys), T.netName);
      case 'chatName': return H.chatName(i.x, i.bare);
      case 'whoOf': case 'whoLine': return T[fn](i.k);
      case 'netName': return T.netName(i.id);
      case 'named': return T.named(DATA[i.list])(i.id);
      default: return H[fn](Object.values(i)[0]);
    }
  });
}

if (process.env.GEN_ZONE) {
  process.stdout.write(JSON.stringify(run()));
} else {
  const runs = ZONES.map((zone) => {
    const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], { env: { ...process.env, TZ: zone, GEN_ZONE: zone }, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`${zone}: ${r.stderr}`);
    return JSON.parse(r.stdout);
  });
  CASES.forEach((c, k) => {
    if (runs.some((r) => JSON.stringify(r[k]) !== JSON.stringify(runs[0][k]))) throw new Error(`${c.name}: the zones differ`);
  });
  const out = {
    _note: 'The Homepool tab\'s words (app/vendor/crundi-homepool.js): bytes, stamp, localValue, plural, exitOf, nodeState, poolWhy, overCap, logWords, answeredWhere, chatName, plainOf, and the tab\'s netName, named, whoOf and whoLine, run in node by native-v2/tools/fixtures/gen-homepool-words.mjs (never edit by hand: run it again). A case: fn, name, input (the arguments by their names) and expect (what the web returned; exitOf and nodeState { dot, word }). A time in an input is { "$local": "YYYY-MM-DD HH:MM" } (that local time as ms) or { "$iso": "YYYY-MM-DD HH:MM" } (that local time as an ISO string in UTC); now is a local time; the words are the same in every zone (made in ' + ZONES.join(' and ') + '). stamp and nodeState are given now; answeredWhere reads Date.now, which is now. logWords looks names up in data: named(data.nodes), named(data.keys) and netName; netName and named read data too (named: input.list is the list). chatName, whoOf and whoLine give markup: the text escaped (& < > " \').',
    now: NOW,
    data: DATA,
    cases: CASES.map((c, k) => ({ ...c, expect: runs[0][k] })),
  };
  const file = path.join(ROOT, 'scripts/fixtures/homepool-words.json'), text = JSON.stringify(out, null, 1) + '\n';
  // --check (scripts/test-tab-words.mjs): nothing is written; the rows that are no longer what the web says, and exit 1.
  if (process.argv.includes('--check')) {
    const had = JSON.parse(readFileSync(file, 'utf8')), now = JSON.parse(text);
    const off = now.cases.filter((c, i) => JSON.stringify(c) !== JSON.stringify(had.cases[i])).map((c) => `${c.fn || ''} ${c.name}: ${JSON.stringify(c.expect)}`);
    if (had.cases.length !== now.cases.length) off.push(`${had.cases.length} cases in the file, ${now.cases.length} here`);
    if (off.length) { console.error(off.join('\n')); process.exitCode = 1; }
  } else {
    writeFileSync(file, text);
    console.log(`homepool-words.json: ${CASES.length} cases`);
  }
}
