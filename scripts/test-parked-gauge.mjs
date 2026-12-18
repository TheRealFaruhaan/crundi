#!/usr/bin/env node
/**
 * test-parked-gauge.mjs — what the parked card's gauge and the chooser's rows are told
 * (docs/build/redesign-4.md, 2.2 and 2.6; capability 'parked-gauge'):
 *   - transcriptStats: the model of the last main-thread assistant record with usage, "<synthetic>"
 *     skipped, the sidechain's as a fallback, '' for a tail without one; the tokens as before;
 *   - nameOf; pointOf with a saved size, with Auto and a learnt Auto window, with nothing learnt (0);
 *   - parked rows carry gauge and long (size only, O2), heavy and tokens unchanged, none for a shell;
 *     a settings change moves compactAt at the next listing without reading the transcript again;
 *   - GET /api/panes/<id> (source: 200 with the row, 404 "This pane is not parked");
 *   - /api/ui-sessions/resumable rows carry model, modelName, window, compactAt, lastUsedAt, long.
 * Windows-safe: temp HOME, USERPROFILE and CLAUDE_CONFIG_DIR; files read are CRLF-normalised.
 *
 * Run: node scripts/test-parked-gauge.mjs
 */

import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, utimesSync, statSync } from 'node:fs';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'crundi-parked-gauge-'));
writeFileSync(join(tmp, 'env'), '');
process.env.DATA_DIR = join(tmp, 'data');
process.env.DOTENV_PATH = join(tmp, 'env');
mkdirSync(process.env.DATA_DIR, { recursive: true });
process.env.PROJECTS_DIR = join(tmp, 'projects');
const projDir = join(tmp, 'projects', 'proj');
mkdirSync(projDir, { recursive: true });
const home = join(tmp, 'home');
mkdirSync(home, { recursive: true });
process.env.HOME = process.env.USERPROFILE = home;
const cfg = join(tmp, 'claude-config');
mkdirSync(cfg, { recursive: true });
process.env.CLAUDE_CONFIG_DIR = cfg;
delete process.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW;
process.on('exit', () => { try { rmSync(tmp, { recursive: true, force: true }); } catch { /* leave it */ } });

let failed = 0;
const ok = (c, l, d) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (c || d === undefined ? '' : ' -> ' + d)); if (!c) failed++; };
const read = (...p) => readFileSync(join(root, ...p), 'utf8').replace(/\r\n/g, '\n');

const { modelStore, nameOf } = await import('../src/chat-models.js');
const store = modelStore(process.env.DATA_DIR);
const ui = await import('../src/claude-ui.js');
const { createPanes } = await import('../src/panes.js');

// Transcripts live where Claude Code keeps them: <home>/.claude/projects/<encoded cwd>/<uuid>.jsonl.
const tdir = join(home, '.claude', 'projects', resolve(projDir).replace(/[^a-zA-Z0-9]/g, '-'));
mkdirSync(tdir, { recursive: true });
const asst = (model, ctx, extra = {}) => JSON.stringify({ type: 'assistant', ...extra, message: { model, role: 'assistant', content: [{ type: 'text', text: 'x' }], usage: { input_tokens: 10, cache_read_input_tokens: ctx - 10, cache_creation_input_tokens: 0, output_tokens: 3 } } });
const user = (t) => JSON.stringify({ type: 'user', message: { role: 'user', content: t } });
const UUID = {
  main: '11111111-1111-1111-1111-111111111111',
  synth: '22222222-2222-2222-2222-222222222222',
  side: '33333333-3333-3333-3333-333333333333',
  none: '44444444-4444-4444-4444-444444444444',
  long: '55555555-5555-5555-5555-555555555555',
  unknown: '66666666-6666-6666-6666-666666666666',
};
const tfile = (u) => join(tdir, u + '.jsonl');
const write = (u, lines) => writeFileSync(tfile(u), lines.join('\r\n') + '\r\n');   // CRLF on purpose
write(UUID.main, [user('hi'), asst('claude-sonnet-5-5', 50_000), asst('claude-opus-5-5', 60_000, { isSidechain: true }), asst('claude-opus-5-5', 70_000), user('more')]);
write(UUID.synth, [user('hi'), asst('claude-haiku-4-5-20251001', 90_000), asst('<synthetic>', 0)]);
write(UUID.side, [user('hi'), asst('claude-fable-5-2', 12_000, { isSidechain: true })]);
write(UUID.none, [user('hi'), JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't', content: 'y'.repeat(2000) }] } })]);
write(UUID.long, [user('hi'), asst('claude-opus-5-5', 123_900)]);
write(UUID.unknown, [user('hi'), asst('claude-mystery-9', 9_000)]);

// ─── transcriptStats ───
const stats = (u) => ui.transcriptStats(tfile(u), statSync(tfile(u)).size);
let t = stats(UUID.main);
ok(t.model === 'claude-opus-5-5' && t.tokens === 70_000, 'stats: the last main-thread assistant record\'s model and tokens (a later sidechain one is not it)', JSON.stringify(t));
t = stats(UUID.synth);
ok(t.model === 'claude-haiku-4-5-20251001', 'stats: "<synthetic>" is skipped', JSON.stringify(t));
t = stats(UUID.side);
ok(t.model === 'claude-fable-5-2' && t.tokens === 12_000, 'stats: only a sidechain record: its model, as a fallback', JSON.stringify(t));
t = stats(UUID.none);
ok(t.model === '' && t.tokens === 0, 'stats: a tail with no assistant record: no model, no second read', JSON.stringify(t));
{
  const src = read('src', 'claude-ui.js');
  const body = src.slice(src.indexOf('export function transcriptStats('), src.indexOf('export function gaugeOf('));
  ok((body.match(/readSync\(/g) || []).length === 1, 'stats: one bounded tail read (source)');
  ok(/function estimateTranscriptTokens\(file, size\) \{\s*return transcriptStats\(file, size\)\.tokens;/.test(src), 'estimateTranscriptTokens stays, as a wrapper');
}

// ─── nameOf ───
ok(nameOf('claude-opus-5-5') === 'Opus 5.5' && nameOf('claude-haiku-4-5-20251001') === 'Haiku 4.5' && nameOf('claude-fable-5-2') === 'Fable 5.2' && nameOf('opus') === 'Opus 5.5', 'nameOf: from the list, else from the id');
ok(nameOf('claude-mystery-9') === '' && nameOf('') === '' && nameOf('<synthetic>') === '', 'nameOf: unknown is \'\'');
// The live server's case (F27): the list comes from Claude Code, whose names are bare ('Opus'). The name keeps
// its version from the full id whatever the list's source; every row below is read against this list.
store.noteInit([
  { value: 'default', displayName: 'Default (recommended)', description: 'Opus 5.5 · Most capable' },
  { value: 'fable', displayName: 'Fable', description: 'For your toughest challenges' },
  { value: 'opus', displayName: 'Opus', description: 'Opus 5.5 · For complex work and everyday tasks' },
  { value: 'sonnet', displayName: 'Sonnet', description: 'For everyday tasks' },
  { value: 'haiku', displayName: 'Haiku', description: 'Fastest for quick answers' },
]);
ok(store.list().source === 'claude' && store.list().models.map((m) => m.name).join(', ') === 'Fable 5.2, Opus 5.5, Sonnet 5.5, Haiku 5.5', 'source claude: the list\'s bare names ("Opus") are listed with their version', store.list().models.map((m) => m.name).join(', '));
ok(store.nameOf('claude-opus-5-5') === 'Opus 5.5' && store.nameOf('opus') === 'Opus 5.5' && store.nameOf('claude-sonnet-5-5[1m]') === 'Sonnet 5.5' && store.nameOf('fable') === 'Fable 5.2' && store.nameOf('claude-haiku-4-5-20251001') === 'Haiku 4.5', 'source claude: the versioned name from the full id', [store.nameOf('claude-opus-5-5'), store.nameOf('opus'), store.nameOf('fable')].join(', '));
ok(nameOf('x-opus', [{ id: 'x-opus', full: 'x-opus', name: 'Opus', description: 'Opus 9.1 · New' }]) === 'Opus 9.1', 'source claude: an id without a version takes the description\'s leading name');
ok(nameOf('x-new', [{ id: 'x-new', full: 'x-new', name: 'Newmodel' }]) === 'Newmodel', 'source claude: else the list\'s name');

// ─── pointOf ───
ok(store.pointOf('claude-opus-5-5', 'auto') === 0, 'pointOf: nothing learnt: 0');
ok(store.pointOf('claude-opus-5-5', 300_000) === 0, 'pointOf: a saved size without a learnt buffer: 0');
store.noteLimits('claude-opus-5-5', { buffer: 33_000, autoMax: 400_000 });
ok(store.pointOf('claude-opus-5-5', 'auto') === 367_000, 'pointOf: Auto with a learnt Auto window: 400k less the buffer (367k, 2.8 item 9)');
ok(store.pointOf('claude-opus-5-5', 300_000) === 267_000, 'pointOf: a saved size less the buffer');
ok(store.pointOf('claude-opus-5-5', 5_000_000) === 967_000, 'pointOf: a saved size over the window is capped at the window');
ok(store.pointOf('opus', 'auto') === 367_000, 'pointOf: an alias finds the full id\'s limits');
ok(store.noteLimits('claude-opus-5-5', { buffer: 33_000, autoMax: 400_000 }) === false, 'noteLimits: nothing written when nothing changed');
ok(JSON.parse(readFileSync(join(process.env.DATA_DIR, 'chat-models.json'), 'utf8')).limits['claude-opus-5-5'].autoMax === 400_000, 'noteLimits: kept in chat-models.json');

// ─── Parked rows ───
const RECORD = (id, sessionId, extra = {}) => ({ id, project: 'proj', kind: 'ui', title: 'Chat ' + id.slice(0, 2), order: 0, sessionId, cwd: projDir, opts: {}, status: 'parked', parkedAt: Date.now() - 3 * 86400_000, reason: 'idle', ...extra });
const ids = { short: 'a'.repeat(16), long: 'b'.repeat(16), shell: 'c'.repeat(16), unknown: 'd'.repeat(16), none: 'e'.repeat(16) };
writeFileSync(join(process.env.DATA_DIR, 'panes.json'), JSON.stringify({ v: 1, panes: {
  [ids.short]: RECORD(ids.short, UUID.main),
  [ids.long]: RECORD(ids.long, UUID.long),
  [ids.shell]: RECORD(ids.shell, '', { kind: 'terminal', opts: { shellOnly: true }, screen: '$ ' }),
  [ids.unknown]: RECORD(ids.unknown, UUID.unknown),
  [ids.none]: RECORD(ids.none, ''),
} }));
// Ten days old by its file time: age must not make it long (O2, size only).
const old = (Date.now() - 10 * 86400_000) / 1000;
utimesSync(tfile(UUID.main), old, old);
let weighs = 0;
const panes = createPanes({
  dataDir: process.env.DATA_DIR, claudeTerminals: null, claudeUi: null,
  readTranscriptHistory: () => ({ messages: [] }),
  getProject: (a) => (a === 'proj' ? { path: projDir } : null),
  timeoutMinutes: () => 0,
  sessionWeight: (cwd, sid) => { weighs++; const w = ui.transcriptWeight(cwd, sid); return w ? { tokens: w.tokens, heavy: w.tokens >= ui.HEAVY_TOKENS, model: w.model, mtimeMs: w.mtimeMs } : null; },
  awayFor: () => false, terminalState: () => 'idle', onChange: () => {},
});
let rows = panes.listParked();
const row = (id) => rows.find((r) => r.id === id);
let s = row(ids.short);
ok(s && s.gauge && s.gauge.tokens === 70_000 && s.gauge.model === 'claude-opus-5-5' && s.gauge.modelName === 'Opus 5.5' && s.gauge.window === 1_000_000, 'row: gauge { tokens, model, modelName, window }', JSON.stringify(s && s.gauge));
ok(s.gauge.compactAt === 367_000, 'row: compactAt from Claude Code\'s saved window (none: Auto) less the buffer', JSON.stringify(s.gauge));
ok(Math.abs(s.gauge.lastUsedAt - old * 1000) < 2000, 'row: lastUsedAt is the transcript\'s mtime', String(s.gauge.lastUsedAt));
ok(JSON.stringify(s.long) === '{"tokens":false}', 'row: long by size only; ten days old is not long (O2)', JSON.stringify(s.long));
ok(s.tokens === 70_000 && s.heavy === false, 'row: tokens and heavy as before (D10)');
ok(!('model' in s) && !('mtimeMs' in s), 'row: the weight cache\'s model and mtime stay off the row (they are in gauge)');
const l = row(ids.long);
ok(l.long.tokens === true && l.heavy === true && l.gauge.tokens === 123_900, 'row: over 100k is long, and heavy', JSON.stringify(l.long));
const sh = row(ids.shell);
ok(sh && !sh.gauge && !sh.long && sh.shellOnly, 'row: a shell has no gauge');
const nn = row(ids.none);
ok(nn && !nn.gauge && !nn.hasSession, 'row: a chat with no conversation has no gauge');
const un = row(ids.unknown);
ok(un.gauge && un.gauge.window === 0 && un.gauge.compactAt === 0 && un.gauge.modelName === '' && un.gauge.tokens === 9_000, 'row: an unknown model: window 0, compactAt 0 (no limit, no tick)', JSON.stringify(un.gauge));

// A Settings change moves the tick at the next listing, with no transcript read.
const before = weighs;
writeFileSync(join(cfg, 'settings.json'), JSON.stringify({ modelSettings: { 'claude-opus-5-5': { autoCompactWindow: 300_000 } } }, null, 2) + '\n');
rows = panes.listParked();
ok(row(ids.short).gauge.compactAt === 267_000 && row(ids.long).gauge.compactAt === 267_000, 'settings: a saved 300k moves compactAt to 267k', JSON.stringify(row(ids.short).gauge));
ok(weighs === before, 'settings: without reading the transcripts again', `${before} -> ${weighs}`);
writeFileSync(join(cfg, 'settings.json'), JSON.stringify({ modelSettings: { 'claude-opus-5-5': { autoCompactWindow: 'auto' } } }, null, 2) + '\n');
// The settings reader caches by mtime and size; make sure the clock moved.
utimesSync(join(cfg, 'settings.json'), new Date(Date.now() + 5000), new Date(Date.now() + 5000));
rows = panes.listParked();
ok(row(ids.short).gauge.compactAt === 367_000, 'settings: "auto" puts it back to Auto\'s point');

// ─── GET /api/panes/<id> (source) ───
{
  const web = read('src', 'webapp.js');
  ok(/const paneGet = path\.match\(\/\^\\\/api\\\/panes\\\/\(\[0-9a-f\]\{16\}\)\$\/\);/.test(web), 'route: GET /api/panes/<id> is matched');
  const body = web.slice(web.indexOf('const paneGet ='), web.indexOf('const paneMatch ='));
  ok(/isConfined\(principal\)\) return json\(res, \{ ok: false, error: 'Not available' \}, 403\)/.test(body), 'route: owner only, as the pane routes');
  ok(/return json\(res, \{ ok: false, error: 'This pane is not parked' \}, 404\);/.test(body) && /return json\(res, \{ ok: true, pane: \{ \.\.\.row, \.\.\.\(i \? \{ icon: i \} : \{\}\), \.\.\.\(projectName \? \{ projectName \} : \{\}\) \} \}\);/.test(body), 'route: 200 { ok, pane (with icon and the project\'s name, F58) }, else 404 "This pane is not parked" (behaviour: test-phase4-routes)');
  ok(panes.has(ids.short) && !panes.has('f'.repeat(16)), 'route: what it asks (panes.has) tells parked from not');
  ok(/'parked-gauge'/.test(read('src', 'client-version.js')), 'capability parked-gauge is listed');
}

// ─── Resumable rows ───
{
  const list = ui.listResumable(projDir);
  const r = list.find((x) => x.id === UUID.long);
  ok(r && r.model === 'claude-opus-5-5' && r.modelName === 'Opus 5.5' && r.window === 1_000_000 && r.compactAt === 367_000 && r.long && r.long.tokens === true && r.tokens === 123_900 && r.lastUsedAt > 0, 'resumable: model, modelName, window, compactAt, lastUsedAt, long', JSON.stringify(r));
  const u = list.find((x) => x.id === UUID.unknown);
  ok(u && u.window === 0 && u.compactAt === 0 && u.long.tokens === false, 'resumable: an unknown model has window 0 and no point');
  ok(list.every((x) => typeof x.sizeBytes === 'number' && typeof x.ageHours === 'number' && typeof x.title === 'string'), 'resumable: the old fields stay');
}

console.log(failed ? `\n${failed} FAILED` : '\nAll passed.');
process.exit(failed ? 1 : 0);
