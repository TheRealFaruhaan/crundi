// Makes scripts/fixtures/schedule-words.json from the web's own whenWords, doesWords and condWords (and the past and
// dateWords they call) of app/vendor/crundi-schedule.js, loaded with crundi-ds.js (its dateText) in a node vm with the
// least window and document they need; past and dateWords are reached by a line put before the file's last "})();",
// in the vm only. Each zone is a run of its own: the script starts itself again with TZ set, Date.now fixed at NOW
// (local), and both runs must give the same words.
// From the repository root:
//   node native-v2/tools/fixtures/gen-schedule-words.mjs
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const ZONES = ['UTC', 'Asia/Kolkata'];
const NOW = '2026-12-23 10:00';
const LABELS = { todo: 'To do', doing: 'In progress', done: 'Done' };
const once = (date, time) => ({ mode: 'once', date, time });
const days = (d, time = '09:00') => ({ mode: 'recurring', time, days: d });

const CASES = [
  ['whenWords', 'nothing', { w: null }],
  ['whenWords', 'a webhook', { w: { mode: 'webhook' } }],
  ['whenWords', 'a webhook with a time', { w: { mode: 'webhook', time: '09:00' } }],
  ['whenWords', 'no time', { w: { mode: 'recurring', days: [1] } }],
  ['whenWords', 'an empty time', { w: { mode: 'recurring', time: '', days: [1] } }],
  ['whenWords', 'not an object', { w: 'soon' }],
  ['whenWords', 'once, no date', once('', '09:00')],
  ['whenWords', 'once, tomorrow', once('2026-12-24', '23:00')],
  ['whenWords', 'once, next year', once('2027-01-01', '09:00')],
  ['whenWords', 'once, today later', once('2026-12-23', '18:30')],
  ['whenWords', 'once, two minutes ago: past', once('2026-12-23', '09:58')],
  ['whenWords', 'once, a minute ago: not yet past', once('2026-12-23', '09:59')],
  ['whenWords', 'once, last year: past with its year', once('2025-12-23', '09:00')],
  ['whenWords', 'once, a date that is not one', once('24/12/2026', '09:00')],
  ['whenWords', 'once, 31 Feb rolls into March', once('2026-02-31', '09:00')],
  ['whenWords', 'once, year 0050 reads as 1950', once('0050-01-01', '09:00')],
  ['whenWords', 'once, 25:00 is the next day at 01:00', once('2026-12-22', '25:00')],
  ['whenWords', 'once, 34:30 the day before is 10:30 today, to come', once('2026-12-22', '34:30')],
  ['whenWords', 'once, a time that is not one counts as 00:00', once('2026-12-23', 'noon')],
  ['whenWords', 'once, seconds are left out', once('2026-12-23', '09:59:59')],
  ['whenWords', 'once, hours alone', once('2026-12-23', '9')],
  ['whenWords', 'no days', { w: { mode: 'recurring', time: '09:00' } }],
  ['whenWords', 'days not a list', { w: days('1,2') }],
  ['whenWords', 'an empty list of days', { w: days([]) }],
  ['whenWords', 'every day', { w: days([0, 1, 2, 3, 4, 5, 6]) }],
  ['whenWords', 'every day, any order and twice', { w: days([6, 5, 4, 3, 2, 1, 0, 3]) }],
  ['whenWords', 'weekdays', { w: days([5, 4, 3, 2, 1]) }],
  ['whenWords', 'weekdays as strings', { w: days(['1', '2', '3', '4', '5']) }],
  ['whenWords', 'weekends', { w: days([6, 0]) }],
  ['whenWords', 'one day', { w: days([3], '07:15') }],
  ['whenWords', 'Sunday alone', { w: days([0]) }],
  ['whenWords', 'some days, Monday first', { w: days([5, 1, 3]) }],
  ['whenWords', 'Sunday comes last', { w: days([0, 1]) }],
  ['whenWords', 'out of range, twice, not numbers', { w: days(['1', 1, 7, -1, 'x', null, 2, true]) }],
  ['whenWords', 'null is Sunday', { w: days([null]) }],
  ['whenWords', 'a fraction alone is no day', { w: days([1.5]) }],
  ['whenWords', 'a fraction among days is left out', { w: days([1.5, 2]) }],
  ['whenWords', 'six and a fraction are not every day', { w: days([0, 1, 2, 3, 4, 5, 0.5]) }],
  ['whenWords', 'a time that is a number', { w: days([1], 900) }],
  ['whenWords', 'a recurring date is not read', { w: { mode: 'recurring', time: '09:00', date: '2020-01-01', days: [2] } }],

  ['doesWords', 'nothing', { a: null }],
  ['doesWords', 'an unknown kind', { a: { kind: 'robot' } }],
  ['doesWords', 'an agent, nothing set', { a: { kind: 'agent' } }],
  ['doesWords', 'an agent, all of it', { a: { kind: 'agent', model: 'opus', effort: 'high', mode: 'skip', session: 'continue' } }],
  ['doesWords', 'an agent resumes', { a: { kind: 'agent', model: 'sonnet', mode: 'normal', session: 'resume', sessionId: 'abcdef1234567890' } }],
  ['doesWords', 'an agent resumes no session', { a: { kind: 'agent', session: 'resume' } }],
  ['doesWords', 'an agent, a new session and no effort', { a: { kind: 'agent', model: '', effort: '', session: 'new' } }],
  ['doesWords', 'an agent, a model that is a number', { a: { kind: 'agent', model: 5 } }],
  ['doesWords', 'a chat, all of it', { a: { kind: 'chat', model: 'haiku', effort: 'low', mode: 'skip', session: 'resume' } }],
  ['doesWords', 'a chat does not continue', { a: { kind: 'chat', session: 'continue' } }],
  ['doesWords', 'a chat, nothing set', { a: { kind: 'chat' } }],
  ['doesWords', 'a command', { a: { kind: 'command', command: 'npm test' } }],
  ['doesWords', 'a command, none set', { a: { kind: 'command', command: '' } }],
  ['doesWords', 'a service by its name', { a: { kind: 'service', serviceKey: 'atlas:web', op: 'start' }, services: [{ key: 'atlas:db', name: 'Database' }, { key: 'atlas:web', name: 'Web server' }] }],
  ['doesWords', 'a service stops', { a: { kind: 'service', serviceKey: 'atlas:web', op: 'stop' }, services: [{ key: 'atlas:web', name: 'Web server' }] }],
  ['doesWords', 'a service toggles', { a: { kind: 'service', serviceKey: 'atlas:web', op: 'toggle' }, services: [{ key: 'atlas:web', name: 'Web server' }] }],
  ['doesWords', 'a service, an unknown op starts', { a: { kind: 'service', serviceKey: 'atlas:web', op: 'pause' }, services: [{ key: 'atlas:web', name: 'Web server' }] }],
  ['doesWords', 'a service gone: the key after its last colon', { a: { kind: 'service', serviceKey: 'atlas:api:worker', op: 'stop' }, services: [] }],
  ['doesWords', 'a service, no services list', { a: { kind: 'service', serviceKey: 'redis' } }],
  ['doesWords', 'a service, no key', { a: { kind: 'service', op: 'toggle' }, services: [{ key: 'x', name: 'X' }] }],
  ['doesWords', 'a service, a key ending in a colon', { a: { kind: 'service', serviceKey: 'atlas:' } }],
  ['doesWords', 'a service found with no name', { a: { kind: 'service', serviceKey: 'atlas:web' }, services: [{ key: 'atlas:web' }] }],
  ['doesWords', 'a service with no key matches one with none', { a: { kind: 'service' }, services: [{ name: 'Keyless' }] }],

  ['condWords', 'usage, 5h below', { c: { type: 'usage', metric: 'five', op: 'below', value: 80 } }],
  ['condWords', 'usage, weekly above', { c: { type: 'usage', metric: 'week', op: 'above', value: 50 } }],
  ['condWords', 'usage, equal is "at"', { c: { type: 'usage', op: 'equal', value: 12.5 } }],
  ['condWords', 'usage, no op is below', { c: { type: 'usage', value: '40' } }],
  ['condWords', 'usage, an unknown op is below', { c: { type: 'usage', op: 'over', value: 0 } }],
  ['condWords', 'usage, no value is 0', { c: { type: 'usage', op: 'above' } }],
  ['condWords', 'terminals', { c: { type: 'terminals', op: 'above', value: 3 } }],
  ['condWords', 'terminals, no value', { c: { type: 'terminals', op: 'equal' } }],
  ['condWords', 'a subtask with its status', { c: { type: 'kanban', todoId: 't1', status: 'open' } }],
  ['condWords', 'a subtask, done by default', { c: { type: 'kanban', todoId: 't1' } }],
  ['condWords', 'a card by its column name', { c: { type: 'kanban', taskId: 'k1', status: 'doing' }, label: true }],
  ['condWords', 'a card, a column the board does not name', { c: { type: 'kanban', status: 'Review' }, label: true }],
  ['condWords', 'a card, no status, a label', { c: { type: 'kanban' }, label: true }],
  ['condWords', 'a card without a label', { c: { type: 'kanban', status: 'Review' } }],
  ['condWords', 'a card, no status, no label', { c: { type: 'kanban' } }],
  ['condWords', 'a time condition has no words', { c: { type: 'time', at: '09:00' } }],
  ['condWords', 'an unknown type', { c: { type: 'weather', op: 'below', value: 3 } }],

  ['past', 'not once', { w: days([1]) }],
  ['past', 'nothing', { w: null }],
  ['past', 'once, no time', { w: once('2026-12-01', '') }],
  ['past', 'once, gone by', { w: once('2026-12-01', '08:00') }],
  ['past', 'once, to come', { w: once('2026-12-30', '08:00') }],
  ['past', 'once, a date that is not one', { w: once('soon', '08:00') }],

  ['dateWords', 'this year', { s: '2026-03-07' }],
  ['dateWords', 'today, still the date', { s: '2026-12-23' }],
  ['dateWords', 'another year', { s: '2025-12-20' }],
  ['dateWords', 'not a date', { s: '2026-3-7' }],
  ['dateWords', 'empty', { s: '' }],
  ['dateWords', 'month 00 is the December before', { s: '2026-00-10' }],
  ['dateWords', 'day 00 is the last of the month before', { s: '2026-03-00' }],
].map(([fn, name, input]) => ({ fn, name, input: input.mode ? { w: input } : input }));

function local(s) {
  const [y, mo, d, h, mi] = s.split(/[- :]/).map(Number);
  return new Date(y, mo - 1, d, h, mi).getTime();
}

function run() {
  const now = local(NOW);
  Date.now = () => now;
  const window = { addEventListener() {} };
  const context = vm.createContext({ window, document: { addEventListener() {} }, Date, Math, Number, String, Array, Object, JSON, isFinite, Uint32Array });
  vm.runInContext(readFileSync(path.join(ROOT, 'app/vendor/crundi-ds.js'), 'utf8'), context, { filename: 'crundi-ds.js' });
  const src = readFileSync(path.join(ROOT, 'app/vendor/crundi-schedule.js'), 'utf8'), end = src.lastIndexOf('})();');
  vm.runInContext(src.slice(0, end) + '  window.__sw = { past: past, dateWords: dateWords };\n' + src.slice(end), context, { filename: 'crundi-schedule.js' });
  const S = window.CrundiSchedule, I = window.__sw;
  const label = (s) => LABELS[s] || (s == null ? '' : String(s));
  return CASES.map(({ fn, input: i }) => {
    if (fn === 'whenWords') return S.whenWords(i.w);
    if (fn === 'doesWords') return S.doesWords(i.a, i.services);
    if (fn === 'condWords') return S.condWords(i.c, i.label ? label : null);
    if (fn === 'past') return I.past(i.w);
    return I.dateWords(i.s);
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
    if (runs.some((r) => r[k] !== runs[0][k])) throw new Error(`${c.name}: the zones differ: ${runs.map((r) => r[k]).join(' | ')}`);
  });
  const out = {
    _note: 'The Schedule tab\'s words: whenWords(w), doesWords(a, services) and condWords(c, statusLabel) of app/vendor/crundi-schedule.js, with past(w) and dateWords(s) that they call, run in node by native-v2/tools/fixtures/gen-schedule-words.mjs (never edit by hand: run it again). A case: fn, name, input (the arguments by their names) and expect (what the web returned). now is a local time ("YYYY-MM-DD HH:MM"), the same words in every zone (made in ' + ZONES.join(' and ') + '). condWords: input.label true means statusLabel maps todo, doing and done to the names in labels and gives any other status back as it is ("" for none); else no statusLabel.',
    now: NOW,
    labels: LABELS,
    cases: CASES.map((c, k) => ({ ...c, expect: runs[0][k] })),
  };
  const file = path.join(ROOT, 'scripts/fixtures/schedule-words.json'), text = JSON.stringify(out, null, 1) + '\n';
  // --check (scripts/test-tab-words.mjs): nothing is written; the rows that are no longer what the web says, and exit 1.
  if (process.argv.includes('--check')) {
    const had = JSON.parse(readFileSync(file, 'utf8')), now = JSON.parse(text);
    const off = now.cases.filter((c, i) => JSON.stringify(c) !== JSON.stringify(had.cases[i])).map((c) => `${c.fn || ''} ${c.name}: ${JSON.stringify(c.expect)}`);
    if (had.cases.length !== now.cases.length) off.push(`${had.cases.length} cases in the file, ${now.cases.length} here`);
    if (off.length) { console.error(off.join('\n')); process.exitCode = 1; }
  } else {
    writeFileSync(file, text);
    console.log(`schedule-words.json: ${CASES.length} cases`);
  }
}
