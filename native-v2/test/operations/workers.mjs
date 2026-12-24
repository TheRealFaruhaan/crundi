// The Workers tab against the test server, with a PC played here (docs/build/
// redesign-8-cloud.md, job AF): no real PC is joined. It joins with the code the
// tab shows and speaks the worker's own protocol (specs/workers-protocol.md):
// the code goes and the PC is there, a switch the server refuses comes back,
// storage in its eight states, a copy with work in it removed by its folder's
// typed name, several ticked by name, a cleanup with a refusal, a job with its
// output, a terminal, a reconnect that ends it, its key. Still for 3 s.
//
//   (a fresh native-v2/tools/stub-server.sh <port>, and the variables of test/lib.mjs)
//   dbus-run-session -- xvfb-run -a -s "-screen 0 1440x900x24" node native-v2/test/operations/workers.mjs
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const wk = (s) => s.areas?.ops?.workers || {};
const page = (s) => wk(s).page || {};
const store = (s) => page(s).storage || {};
const copy = (s, id) => (store(s).groups || []).flatMap((g) => g.copies).find((c) => c.id === id);
/** A question of the shared layer, by its title. */
const asks = (s, title) => (s.dialog && s.dialog.title === title ? s.dialog : null);

/** A PC as the worker's program is to the server: what it has, and what it does when asked. */
function pcOf(server, key, { caps = ['info', 'terminal', 'pause', 'jobs', 'storage'], hostname = 'studio-pc' } = {}) {
  const ws = new WebSocket(server.replace('http', 'ws') + '/api/workers/link', { headers: { Authorization: 'Bearer ' + key } });
  const pc = { ws, got: [], copies: [], scans: 0, slow: 0, fails: '', typed: '' };
  const send = (m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };
  pc.send = send;
  pc.of = (type) => pc.got.filter((m) => m.type === type);
  pc.report = () => ({
    at: Date.now(), tookMs: 2100, sizes: 'length', workDir: '/work', disk: { free: 5e9, total: 2e10 }, partial: false,
    total: pc.copies.reduce((n, c) => n + c.bytes, 0) + 700, copies: pc.copies, temp: [{ id: 'temp:pieces', what: 'bundles and tars of pulls and uploads', bytes: 700, files: 1 }],
  });
  const clean = (m) => {
    const results = [];
    const one = (r) => { results.push(r); send({ type: 'storage.progress', req: m.req, result: r }); };
    for (const id of m.copies || []) {
      const c = pc.copies.find((x) => x.id === id);
      if (!c) { one({ id, action: 'delete', ok: false, freed: 0, refused: 'not-found', error: 'This PC has no such copy.' }); continue; }
      if (c.busy) { one({ id, action: 'delete', ok: false, freed: 0, refused: 'in-use', error: 'In use.' }); continue; }
      if (c.work !== 'no' && !(m.confirm || []).includes(id)) { one({ id, action: 'delete', ok: false, freed: 0, refused: 'work', error: 'It holds work.' }); continue; }
      pc.copies = pc.copies.filter((x) => x !== c);
      one({ id, action: 'delete', ok: true, freed: c.bytes, files: 3 });
    }
    if (m.caches?.own) one({ id: 'temp:pieces', action: 'temp', ok: true, freed: 700, files: 1 });
    setTimeout(() => send({ type: 'storage.cleaned', req: m.req, results, freed: results.reduce((n, r) => n + r.freed, 0), disk: { free: 6e9, total: 2e10 } }), pc.slow);
  };
  ws.on('message', (raw) => {
    const m = JSON.parse(raw.toString());
    pc.got.push(m);
    const say = (text) => send({ type: 'term.data', ref: m.ref, b64: Buffer.from(text).toString('base64') });
    if (m.type === 'storage.scan') {
      pc.scans++;
      setTimeout(() => send(pc.fails ? { type: 'storage.report', req: m.req, error: pc.fails } : { type: 'storage.report', req: m.req, report: pc.report() }), pc.slow);
    } else if (m.type === 'storage.clean') clean(m);
    else if (m.type === 'term.open') say('sam@studio-pc:~/crundi-work$ ');
    else if (m.type === 'term.input') { const t = Buffer.from(m.b64, 'base64').toString(); pc.typed += t; say(t); } else if (m.type === 'job.start') {
      pc.job = m.job;
      send({ type: 'job.accepted', job: m.job });
      send({ type: 'job.status', job: m.job, phase: 'running' });
      send({ type: 'job.out', job: m.job, off: 0, b64: Buffer.from('Compiling harbour\n').toString('base64') });
    } else if (m.type === 'job.cancel') { send({ type: 'job.exit', job: m.job, code: null, durationMs: 1200, cancelled: true }); send({ type: 'job.done', job: m.job }); }
  });
  ws.on('error', () => { /* the server ended it */ });
  ws.on('open', () => {
    send({ type: 'hello', proto: 1, kind: 'app', version: '1.31.0', caps, jobs: [], info: { os: 'linux', osVersion: '24.04', arch: 'x86_64', hostname, workDir: '/work', ramMb: 16384, ramFreeMb: 8192, idleSec: 4, onBattery: false, cpu: { model: 'Test CPU', threads: 8 }, disk: { freeMb: 5000, totalMb: 20000 }, tools: { git: '2.47.1', node: '22.12.0' } } });
    send({ type: 'log', level: 'warn', text: 'A pull took 41 s' });
  });
  return pc;
}

const at = Date.now() - 86400000;
const COPIES = () => [
  { id: 'jobs:harbour', kind: 'jobs', project: 'harbour', source: 'copy', folder: 'harbour@copy', bytes: 8e8, files: 22, cacheBytes: 3e8, caches: ['node_modules'], usedAt: at, inUse: false, work: 'no' },
  { id: 'chat:1111aaaa2222bbbb', kind: 'chat', chat: '1111aaaa2222bbbb', project: 'harbour', source: 'copy', folder: 'harbour@copy-1111aaaa2222bbbb', bytes: 3e8, files: 8, cacheBytes: 0, caches: [], usedAt: at, inUse: false, work: 'yes', why: 'Files changed since its work was last brought back.' },
  { id: 'chat:3333cccc4444dddd', kind: 'chat', chat: '3333cccc4444dddd', project: 'harbour', source: 'copy', folder: 'harbour@copy-3333cccc4444dddd', bytes: 2e8, files: 8, cacheBytes: 0, caches: [], usedAt: at, inUse: false, work: 'yes', why: 'Files changed since its work was last brought back.' },
  { id: 'chat:5555eeee6666ffff', kind: 'chat', chat: '5555eeee6666ffff', project: 'harbour', source: 'copy', folder: 'harbour@copy-5555eeee6666ffff', bytes: 1e8, files: 8, cacheBytes: 0, caches: [], usedAt: at, inUse: false, work: 'yes', why: 'Files changed since its work was last brought back.' },
];

export async function run(T, t) {
  const act = (n, ...args) => T.ui(`ops:workers-${n}`, ...args.map(String));
  const api = async (body) => (await T.api.http('POST', '/api/workers', body)).body || {};
  const snap = (file) => T.snap('operations', file);
  /** 3 s with none of the tab's views drawn. */
  const still = async (name) => {
    await T.ui('toasts-clear');
    await T.settle?.();
    const mine = (s) => Object.fromEntries(Object.entries(s.renders || {}).filter(([k]) => k.startsWith('workers') || k.startsWith('shell-')));
    const a = mine(await T.state());
    await t.sleep(3000);
    const b = mine(await T.state());
    const more = Object.entries(b).filter(([k, n]) => n !== (a[k] ?? 0));
    t.check(`${name}: still for 3 s, nothing of it is drawn`, more.length === 0, more);
  };

  await T.ui('tab', 'workers');
  let s = await T.until('the tab loads, with no PC', (s) => wk(s).loaded && wk(s).rows.length === 0 && wk(s).sel === null);
  await snap('workers-empty');

  // ─── A code, and a PC that joins with it ───
  await act('add');
  s = await T.until('a code is shown', (s) => /^[A-Z0-9-]{8,9}$/.test(wk(s).adding?.code || '') && /^\d\d:\d\d$/.test(wk(s).adding?.until || ''));
  const code = wk(s || {}).adding?.code;
  await snap('workers-code');
  const joined = await T.api.http('POST', '/api/workers/join', { code, name: 'Studio PC', deviceId: 'dev-1', kind: 'app', version: '1.31.0', os: 'linux' });
  const { id, key } = joined.body || {};
  t.check('the PC joins with it', !!id && !!key, joined.body);
  let pc = pcOf(T.SERVER, key);
  pc.copies = COPIES();
  s = await T.until('it is in the list, and the code went', (s) => wk(s).rows?.length === 1 && wk(s).rows[0].dot === 'ok' && wk(s).adding === null);
  if (s) t.check('its page is open beside the list', wk(s).wide && wk(s).sel === id && page(s).figures.some(([k, v]) => k === 'Host name' && v === 'studio-pc'), page(s).figures);
  t.check('its words', /^Online, connected .*1\.31\.0/.test(page(await T.state()).head || ''), page(await T.state()).head);

  // ─── What it may do ───
  await act('set', 'allowCommands', 'false');
  await T.until('a switch goes at once', (s) => page(s).may?.allowCommands === false, 1000);
  await t.sleep(500);
  t.check('and the server has it', (await T.api.http('GET', '/api/workers')).body.workers[0].allowCommands === false);
  await act('set', 'allowCommands', 'true');
  await act('away', '15');
  await T.until('only after 15 minutes away', (s) => page(s).may?.away === 15);
  await act('away', '0');
  await T.until('any time again', (s) => page(s).may?.away === 0);
  // From the PC itself.
  pc.send({ type: 'paused', paused: true });
  await T.until('paused on the PC: its row and its switch say so', (s) => page(s).may?.paused === true && wk(s).rows[0].dot === 'warn');
  pc.send({ type: 'paused', paused: false });
  await T.until('and resumed', (s) => page(s).may?.paused === false);

  // ─── Storage, in its states ───
  t.check('opening it asked for no scan', pc.scans === 0, pc.scans);
  await T.until('never measured', (s) => store(s).state === 'empty' && !store(s).scanning);
  pc.slow = 1500;
  await act('measure');
  await T.until('measuring, said at once', (s) => store(s).state === 'empty' && store(s).scanning, 1000);
  s = await T.until('measured: its copies by project', (s) => store(s).state === 'report' && !store(s).scanning && store(s).groups?.[0]?.copies.length === 4);
  if (s) t.check('one the server has no record of is not vouched for', copy(s, 'chat:1111aaaa2222bbbb').work !== 'No work left here' && store(s).groups[0].project === 'harbour' && store(s).own.length === 1, store(s).groups);
  t.check('one press, one scan', pc.scans === 1, pc.scans);
  pc.slow = 0;
  await still('a PC and what is on it');
  await snap('workers-storage');
  pc.fails = 'The disk could not be read';
  await act('measure');
  await T.until('a scan that fails keeps the report', (s) => store(s).state === 'report' && !store(s).scanning && store(s).groups.length === 1);
  pc.fails = '';

  // ─── Removing: nothing on a guess ───
  const typed = 'harbour@copy-1111aaaa2222bbbb';
  await act('ask', 'copies', 'chat:1111aaaa2222bbbb');
  s = await T.until('a copy with work asks for its folder\'s name', (s) => wk(s).sheet?.label?.endsWith(typed) && wk(s).sheet.waits);
  for (const c of 'harbour') await T.key(c);
  await T.key('Enter');
  await T.until('part of the name removes nothing, and says so', (s) => wk(s).sheet?.wrong === 'Type the folder’s name as it is shown' && wk(s).sheet.typed === 'harbour');
  await snap('workers-remove-typed');
  t.check('nothing was sent', pc.of('storage.clean').length === 0);
  await T.key('Escape');
  await T.until('Esc closes it', (s) => !wk(s).sheet);
  await act('ask', 'copies', 'chat:1111aaaa2222bbbb');
  await T.until('asked again, with nothing in it', (s) => wk(s).sheet?.typed === '');
  await act('sheet', 'name', typed);
  pc.slow = 1200;
  await act('sheet', 'ok');
  await T.until('its whole name: a cleanup is under way', (s) => !wk(s).sheet && store(s).clean?.running && store(s).act === false);
  s = await T.until('done, with what it freed', (s) => /^Cleanup done: freed 28\d MB$/.test(store(s).clean?.head || ''));
  if (s) t.check('it went by its name', store(s).clean.rows.length === 1 && store(s).clean.rows[0][0].includes(typed), store(s).clean.rows);
  t.check('confirmed by its id', JSON.stringify(pc.of('storage.clean')[0]?.confirm) === '["chat:1111aaaa2222bbbb"]', pc.of('storage.clean')[0]);
  await T.until('and the list is measured again', (s) => store(s).groups?.[0]?.copies.length === 3);
  await act('clean-seen');
  await T.until('put away', (s) => store(s).clean === null);

  // Several: each with work is ticked by name; one the PC refuses stays, and says why.
  pc.slow = 0;
  pc.copies.find((c) => c.id === 'jobs:harbour').busy = true;
  for (const c of ['jobs:harbour', 'chat:3333cccc4444dddd', 'chat:5555eeee6666ffff']) await act('choose', c, 'true');
  await T.until('three are chosen', (s) => store(s).chosen.length === 3);
  await snap('workers-chosen');
  await act('ask', 'copies', 'jobs:harbour', 'chat:3333cccc4444dddd', 'chat:5555eeee6666ffff');
  s = await T.until('each with work is named', (s) => wk(s).sheet?.ticks?.length === 2);
  await act('sheet', 'tick', '0');
  await act('sheet', 'ok');
  s = await T.until('one went, one was refused', (s) => /1 item not removed$/.test(store(s).clean?.head || ''));
  if (s) t.check('the refusal in the fixture\'s words', store(s).clean.rows.some((r) => r[1].includes('It is in use: a chat, a pull, a terminal or a job has it open. End that first, then try again.')), store(s).clean.rows);
  const sent = pc.of('storage.clean')[1] || {};
  t.check('the one left unticked was not sent', sent.copies?.length === 2 && sent.confirm?.length === 1 && !sent.copies.includes(pc.copies.find((c) => c.chat)?.id), sent);
  await T.until('nothing is chosen any more', (s) => store(s).chosen.length === 0);
  await snap('workers-cleaned');

  // ─── A job a chat runs ───
  const chat = (await T.api.http('POST', '/api/ui-sessions/create', { project: 'demo', title: 'Builds', skipPermissions: true })).body?.id;
  const DATA = process.env.CRUNDI_TEST_DATA || `/tmp/crundi-devtest-${new URL(T.SERVER).port}/data`, file = join(DATA, 'dev-mcp', `${chat}.json`);
  for (let i = 0; i < 80 && !existsSync(file); i++) await t.sleep(250);
  if (existsSync(file)) {
    const KEY = JSON.parse(readFileSync(file, 'utf8')).mcpServers.crundi.env.CRUNDI_API_KEY;
    void fetch(T.SERVER + '/api/mcp/call', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Api-Key': KEY }, body: JSON.stringify({ tool: 'worker_run', args: { alias: 'demo', worker: 'Studio PC', command: 'npm run build', source: 'copy', wait: false } }) }).catch(() => {});
    s = await T.until('a job is in its list, at work', (s) => page(s).jobs?.list?.some((j) => j.running && j.command === 'npm run build'));
    const job = page(s || {}).jobs?.list?.[0]?.id;
    await act('job', job);
    await T.until('open, with what it printed', (s) => page(s).jobs.open === job && page(s).jobs.output?.includes('Compiling harbour'));
    await snap('workers-job');
    await still('a job that runs and prints nothing');
    await act('job-cancel', job);
    await T.until('cancelled', (s) => page(s).jobs.list[0].running === false);
  } else t.check('the chat has its tools', false, file);

  // ─── A terminal, which ends with the connection ───
  await act('term');
  await T.until('a terminal on the PC', (s) => page(s).terminal?.said === 'A shell on the PC' && wk(s).screen?.includes('crundi-work$'));
  await T.key('l'); await T.key('s');
  await T.until('it takes the keys', () => pc.typed === 'ls', 5000);
  await T.until('and shows them', (s) => wk(s).screen.includes('$ ls'));
  await still('an open terminal');
  await snap('workers-terminal');
  if (T.proxy) {
    T.proxy.freeze();
    await T.until('the connection came back: the shell ended, and says so', (s) => page(s).terminal?.said === 'The shell ended.', 90000);
    t.check('what it showed is still there', wk(await T.state()).screen.includes('$ ls'));
    await act('term');
    await T.until('a new one opens', (s) => page(s).terminal?.said === 'A shell on the PC');
  }

  // ─── Another PC: older, then gone ───
  const c2 = (await api({ action: 'code' })).code;
  const two = (await T.api.http('POST', '/api/workers/join', { code: c2, name: 'Build box', deviceId: 'dev-2', kind: 'app', version: '1.20.0', os: 'linux' })).body;
  const old = pcOf(T.SERVER, two.key, { caps: ['info', 'terminal'], hostname: 'build-box' });
  await T.until('a second PC', (s) => wk(s).rows?.length === 2 && wk(s).rows.some((r) => r.name === 'Build box' && r.dot === 'ok'));
  await act('open', two.id);
  await T.until('an older PC app says what it can not do, and the other\'s terminal is closed', (s) => store(s).state === 'needs-update' && page(s).terminal === null);
  t.check('the PC was told', await (async () => { for (let i = 0; i < 20; i++) { if (pc.of('term.close').length) return true; await t.sleep(100); } return false; })());
  old.ws.close();
  await T.until('offline, and never measured', (s) => store(s).state === 'offline' && wk(s).rows.find((r) => r.name === 'Build box').dot === 'idle');

  // ─── Its key ───
  await act('ask', 'revoke');
  await T.until('revoking asks', (s) => asks(s, 'Revoke the key of Build box?'));
  await T.key('Escape');
  await T.until('Esc leaves it', (s) => !s.dialog && page(s).revoked === false);
  await act('ask', 'revoke');
  await T.until('asked again', (s) => asks(s, 'Revoke the key of Build box?'));
  await T.dialog(true);
  await T.until('revoked: its storage says so', (s) => !s.dialog && page(s).revoked && store(s).state === 'revoked');
  await act('reissue');
  await T.until('it may join again with a new code', (s) => /^[A-Z0-9-]{8,9}$/.test(page(s).rejoin || ''));
  await act('history');
  await T.until('its history', (s) => /revoked/.test(page(s).history || ''));
  await act('ask', 'remove');
  await T.until('removing asks', (s) => asks(s, 'Remove Build box?'));
  await T.dialog(true);
  await T.until('forgotten, and its page closed', (s) => wk(s).rows.length === 1 && wk(s).sel === id);

  // ─── Offline with a report, narrow ───
  pc.ws.close();
  await T.until('offline: what it held when it was last measured', (s) => store(s).state === 'offline' && store(s).groups?.length && store(s).act === false);
  await T.d.send({ cmd: 'resize', w: 800, h: 700 });
  await T.until('narrow, the page alone', (s) => !wk(s).wide);
  await act('back');
  await T.until('Back to the list', (s) => wk(s).sel === null);
  await snap('workers-narrow');
  await still('the list alone');
  await T.d.send({ cmd: 'resize', w: 1440, h: 900 });
  await T.until('wide again', (s) => wk(s).wide && wk(s).sel === id);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const t = await import('../lib.mjs');
  const T = await t.begin('workers', { proxy: true });
  T.dialog = (ok, value = '') => T.ui('dialog-answer', ok ? 'true' : 'false', value);
  await run(T, t);
  await T.end();
}
