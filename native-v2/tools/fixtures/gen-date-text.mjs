// Makes scripts/fixtures/date-text.json from the web's own CrundiDS.dateText (app/vendor/crundi-ds.js), loaded in a
// node vm with the least window and document it needs. Each zone is a run of its own: the script starts itself again
// with TZ set, so the Date it hands the vm reads that zone's local time. The zones have no clock change, so one offset
// holds each. Every time is fixed (no Date.now): the same file every run. From the repository root:
//   node native-v2/tools/fixtures/gen-date-text.mjs
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const ZONES = ['UTC', 'Indian/Maldives', 'Pacific/Marquesas'];
const NOW = '2026-12-23 14:30';

// at: a local time ("YYYY-MM-DD HH:MM", given as ISO and as ms), or { given } handed to dateText as it is.
const CASES = [
  ['today', '2026-12-23 14:02'],
  ['today at 00:00', '2026-12-23 00:00'],
  ['now itself', NOW],
  ['yesterday at 23:59', '2026-12-22 23:59'],
  ['yesterday', '2026-12-22 09:05'],
  ['this year', '2026-03-07 08:00'],
  ['another year', '2025-12-20 14:02'],
  ['the same day a year before', '2025-12-23 14:30'],
  ['a later day', '2026-12-24 00:00'],
  ['now at 00:00, at 23:59 the day before', '2026-12-22 23:59', '2026-12-23 00:00'],
  ['now at 00:00, at the same minute', '2026-12-23 00:00', '2026-12-23 00:00'],
  ['now at 23:59, at 00:00 that day', '2026-12-23 00:00', '2026-12-23 23:59'],
  ['now at 23:59, at 00:00 the next day', '2026-12-24 00:00', '2026-12-23 23:59'],
  ['year end: 31 Dec 23:59 seen on 1 Jan 00:00', '2025-12-31 23:59', '2026-01-01 00:00'],
  ['year end: 1 Jan 00:00 seen on 31 Dec 23:59', '2026-01-01 00:00', '2025-12-31 23:59'],
  ['year end: 31 Dec 23:59 seen then', '2025-12-31 23:59', '2025-12-31 23:59'],
  ['year end: 1 Jan 00:00 seen then', '2026-01-01 00:00', '2026-01-01 00:00'],
  ['clock false, today', '2026-12-23 14:02', NOW, { clock: false }],
  ['clock false, this year', '2026-03-07 08:00', NOW, { clock: false }],
  ['clock false, another year', '2025-12-20 14:02', NOW, { clock: false }],
  ['clock true', '2026-12-23 14:02', NOW, { clock: true }],
  ['today true, today', '2026-12-23 14:02', NOW, { today: true }],
  ['today true, yesterday', '2026-12-22 09:05', NOW, { today: true }],
  ['today false', '2026-12-23 14:02', NOW, { today: false }],
  ['today true and clock false', '2026-12-23 14:02', NOW, { today: true, clock: false }],
  ['year false, another year', '2025-12-20 14:02', NOW, { year: false }],
  ['year false and clock false, another year', '2025-12-20 14:02', NOW, { year: false, clock: false }],
  ['ISO with an offset of +05:00', { given: '2026-12-23T03:30:00+05:00' }],
  ['ISO with an offset of -09:30', { given: '2026-12-23T09:15:00.000-09:30' }],
  ['ISO in UTC with ms', { given: '2026-12-23T00:30:00.250Z' }],
  ['at 0 is 1970, not nothing', { given: 0 }],
  ['null', { given: null }],
  ['empty', { given: '' }],
  ['not a time', { given: 'nonsense' }],
];

function local(s) {
  const [y, mo, d, h, mi] = s.split(/[- :]/).map(Number);
  return new Date(y, mo - 1, d, h, mi).getTime();
}
function localText(ms) {
  const d = new Date(ms), two = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

function run(zone) {
  const window = { addEventListener() {} };
  const context = vm.createContext({ window, document: { addEventListener() {} }, Date, Math, Number, String, Array, Object, isFinite, Uint32Array });
  vm.runInContext(readFileSync(path.join(ROOT, 'app/vendor/crundi-ds.js'), 'utf8'), context, { filename: 'crundi-ds.js' });
  const dateText = window.CrundiDS.dateText;
  const offset = -new Date(local(NOW)).getTimezoneOffset();
  return CASES.map(([name, at, nowAt = NOW, options = {}]) => {
    const now = local(nowAt);
    const given = typeof at === 'string' ? new Date(local(at)).toISOString() : at.given;
    const ms = typeof at === 'string' ? local(at) : typeof given === 'string' && given ? Date.parse(given) : given;
    const atMs = Number.isFinite(ms) ? ms : null;
    for (const t of [atMs, now].filter((x) => x !== null)) if (-new Date(t).getTimezoneOffset() !== offset) throw new Error(`${zone}: a clock change at ${t}`);
    const expect = dateText(given, { now, ...options });
    if (atMs !== null && dateText(atMs, { now, ...options }) !== expect) throw new Error(`${zone} ${name}: ms and ISO differ`);
    const atLocal = atMs === null ? null : localText(atMs);
    return { name, input: { at: given, atMs, atLocal, now, nowLocal: nowAt, options, zone, offset }, expect };
  });
}

if (process.argv[2] && process.argv[2] !== '--check') {
  process.stdout.write(JSON.stringify(run(process.argv[2])));
} else {
  const cases = ZONES.flatMap((zone) => {
    const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), zone], { env: { ...process.env, TZ: zone }, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`${zone}: ${r.stderr}`);
    return JSON.parse(r.stdout);
  });
  const note = 'CrundiDS.dateText(at, { now, ...options }) of app/vendor/crundi-ds.js, as the web answers it: made by '
    + 'native-v2/tools/fixtures/gen-date-text.mjs, which runs the web\'s own function in node once per zone (TZ set), so nobody '
    + 'edits this file. Each case: input.at is what dateText was given (ISO, ms, or a bad value); input.atMs the same time in ms '
    + '(null when it is none), which gives the same answer; input.now is ms; input.options the options passed; input.zone the IANA '
    + 'zone it ran in and input.offset its offset in minutes east of UTC (the zones have no clock change, so it holds for every '
    + 'time here); atLocal and nowLocal are those times read in that zone, for the reader. expect: what dateText gave.';
  const file = path.join(ROOT, 'scripts/fixtures/date-text.json'), text = JSON.stringify({ _note: note, zones: ZONES, cases }, null, 1) + '\n';
  // --check (scripts/test-tab-words.mjs): nothing is written; the rows that are no longer what the web says, and exit 1.
  if (process.argv.includes('--check')) {
    const had = JSON.parse(readFileSync(file, 'utf8')), now = JSON.parse(text);
    const off = now.cases.filter((c, i) => JSON.stringify(c) !== JSON.stringify(had.cases[i])).map((c) => `${c.fn || ''} ${c.name}: ${JSON.stringify(c.expect)}`);
    if (had.cases.length !== now.cases.length) off.push(`${had.cases.length} cases in the file, ${now.cases.length} here`);
    if (off.length) { console.error(off.join('\n')); process.exitCode = 1; }
  } else {
    writeFileSync(file, text);
    console.log(`date-text.json: ${cases.length} cases in ${ZONES.length} zones`);
  }
}
