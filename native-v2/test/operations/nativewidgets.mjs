#!/usr/bin/env node
// The native widgets' host (crates/operations/src/panels/host.rs) against the
// stand-in server, end to end: the four examples from the server, a form
// saved and seen in a second copy, an action, a refused grant, and nothing
// drawn while a widget shows, plays, or plays hidden (redesign-8-3.md 9.11).
//
// It runs in the gallery's window (`ui gallery native:live/<project>/<ids>`
// draws each widget at two places by `panels::host::body`), since the frames
// of the app itself are another's work; so it is a suite of its own and no
// section of operations.mjs. Nothing is heard: under the driver the host has
// a speaker that makes no sound.
//
//   native-v2/tools/stub-server.sh 4790
//   CRUNDI_TEST_SERVER=http://localhost:4790 CRUNDI_TEST_PORT=4791 NATIVE_BIN=… \
//     xvfb-run -a -s "-screen 0 1440x1000x24" node native-v2/test/operations/nativewidgets.mjs
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as t from '../lib.mjs';
const { sleep, check } = t;

process.env.CRUNDI_GALLERY = '1';
// The microphone is this file: none while it is not there. No real one is opened.
const MIC = join(mkdtempSync(join(tmpdir(), 'crundi-nw-mic-')), 'mic.wav');
process.env.CRUNDI_TEST_MIC_WAV = MIC;
process.on('exit', () => rmSync(dirname(MIC), { recursive: true, force: true }));
const T = await t.begin('nativewidgets');
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const base = dirname(T.projDir);
const AREA = 'redesign-8/cloud/AL';
await T.d.send({ cmd: 'resize', w: 1440, h: 1000 });

const KEY = readFileSync(join(base, 'data', '.api-key'), 'utf8').trim();
const mcp = (tool, args) => fetch(T.SERVER + '/api/mcp/call', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Api-Key': KEY }, body: JSON.stringify({ tool, args }) }).then((x) => x.json()).catch((e) => ({ ok: false, error: String(e) }));
const post = (path, body) => T.api.http('POST', path, { project: 'demo', ...body }).then((r) => r.body);
const of = (s, id) => (s.areas?.nativeWidgets || []).find((w) => w.id === id);
const show = (ids) => T.ui('gallery', `native:live/demo/${ids}`);
/** Two copies, read and on the screen. */
const stands = (s, id) => { const w = of(s, id); return w?.state === 'Ready' && w.loaded && w.copies === 2 && w.onScreen === 2; };
/** Which parts of the widgets drew while `f` ran, and the frames. */
async function drawn(f) {
  const nw = (s) => Object.entries(s.renders || {}).filter(([k]) => k.startsWith('nw:') || k.startsWith('native'));
  const a = Object.fromEntries(nw(await T.state()));
  const m = T.frames.mark();
  await f();
  const frames = T.frames.since(m).frames;
  return { frames, parts: Object.fromEntries(nw(await T.state()).map(([k, n]) => [k, n - (a[k] ?? 0)]).filter(([, n]) => n > 0)) };
}
/** A control by its words (the first copy's), pressed as a person does. */
async function press(words) {
  const b = await T.ui('find', words);
  if (!check(`"${words}" is on the screen`, b?.ok, b)) return null;
  await T.mouse('click', b.x + b.w / 2, b.y + b.h / 2);
  await sleep(250);
  return b;
}

// ─── The four examples, from the server ───
{
  const out = execFileSync(process.execPath, [join(ROOT, 'scripts/seed-widgets.mjs'), join(base, 'data'), 'demo'], { env: { ...process.env, DATA_DIR: join(base, 'data'), DOTENV_PATH: join(base, 'config/crundi/.env') } }).toString();
  check('the examples are the server\'s', /Seeded \d+ native/.test(out), out);
}
for (const [id, slot] of [['server', 'tab'], ['task-progress', 'dock'], ['release-builds', 'inline'], ['ci-chip', 'chip']]) {
  await show(id);
  await T.until(`${id} (${slot}) stands at both its places`, (s) => stands(s, id));
  await sleep(600);
  await T.snap(AREA, `example-${id}-native`);
}

// ─── One of our own: a form, an action, one that needs a yes, a sound ───
/** A tone of so many seconds as a WAV (8 kHz, 16 bit). */
function wav(seconds) {
  const n = 8000 * seconds, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(i * 0.3) * 6000), 44 + i * 2);
  return b;
}
const manifest = {
  title: 'Probe', slot: 'cell', sources: { d: { kind: 'push' } },
  actions: { note: { kind: 'event' }, write: { kind: 'file', path: './notes.jsonl', write: 'append-json' } },
  view: { type: 'stack', gap: 12, children: [
    { type: 'form', id: 'order', children: [{ type: 'input', id: 'name', label: 'Name', required: true }], submit: { label: 'Keep it', action: { kind: 'save' } } },
    { type: 'text', text: 'Kept: {{store.order.name}}' },
    { type: 'metric', label: 'Pushed', value: 'd.n' },
    { type: 'row', children: [{ type: 'button', label: 'Leave a note', action: { kind: 'run', name: 'note', params: { from: '{{store.order.name}}' } } }] },
    { type: 'button', label: 'Write a line', action: { kind: 'run', name: 'write', params: { n: 1 } } },
    { type: 'audio', src: './long.wav', title: 'A long tone' },
    { type: 'audio', src: './talk.webm', title: 'From the web' },
  ] },
};
const opened = await mcp('widget_open', { alias: 'demo', id: 'probe', title: 'Probe', slot: 'cell', manifest, data: { d: { n: 1 } } });
check('a widget of our own', opened.ok !== false, opened);
const own = join(T.projDir, '.crundi/widgets/probe');
mkdirSync(own, { recursive: true });
writeFileSync(join(own, 'widget.json'), JSON.stringify(manifest, null, 2));
writeFileSync(join(own, 'long.wav'), wav(40));
writeFileSync(join(own, 'talk.webm'), readFileSync(join(ROOT, 'native-v2/crates/operations/src/panels/host/tones/tone.webm')));
await show('probe');
await T.until('it stands at both its places', (s) => stands(s, 'probe'));
await sleep(500);
await T.snap(AREA, 'probe-native');

// The form: typed in the first copy, saved, and in the words of both.
{
  const b = await T.ui('find', 'Keep it');
  check('the form\'s button is on the screen', b?.ok, b);
  // Its one box stands over it.
  await T.mouse('click', b.x + 60, b.y - 30);
  await sleep(150);
  await T.key('Ada');
  await sleep(150);
  const d = await drawn(async () => { await press('Keep it'); await T.until('the form is saved', (s) => of(s, 'probe')?.store?.order?.name === 'Ada'); await sleep(500); });
  check('the words of both copies follow', d.parts['nw:text'] >= 2, d);
  const kept = (await T.api.http('GET', '/api/widgets/data?project=demo&id=probe')).body;
  check('the server has it', kept?.store?.order?.name === 'Ada' || kept?.data?.store?.value?.order?.name === 'Ada', kept);
  await T.snap(AREA, 'form-saved-in-both-native');
}
// Saved anywhere else: its field and its words in both copies, nothing more.
// (A press moves the keys' place, for which GPUI draws the window once.)
{
  await T.settle(1200, 9000);
  const d = await drawn(async () => { await post('/api/widgets/call', { id: 'probe', op: 'store.set', args: { key: 'order', value: { name: 'Grace' } } }); await sleep(1200); });
  check('saved by another client, both copies follow and the other parts stay', d.parts['nw:text'] === 2 && !d.parts['nw:metric'] && !d.parts['nw:audio'] && !d.parts['nw:button'], d);
}
// Data pushed by Claude: the figure alone, in both.
{
  const d = await drawn(async () => { await mcp('widget_set_data', { alias: 'demo', id: 'probe', source: 'd', value: { n: 2 } }); await sleep(1200); });
  check('a pushed value draws its figure in both copies, once', d.parts['nw:metric'] === 2 && !d.parts['nw:text'] && !d.parts['nw:audio'], d);
}
// An action, heard by Claude.
await press('Leave a note');
await sleep(500);
{
  const got = await mcp('widget_get', { alias: 'demo', id: 'probe' });
  check('the action reached the server, with its words', JSON.stringify(got).includes('"note"') && JSON.stringify(got).includes('Grace'), got);
}
// One that needs the owner's yes: refused with the server's words, then done.
{
  await press('Write a line');
  const s = await T.until('a refused grant says the server\'s words', (s) => /waiting for approval/.test(of(s, 'probe')?.refused || ''));
  await T.snap(AREA, 'refused-grant-native');
  const doc = (await T.api.http('GET', '/api/widgets/doc?project=demo&id=probe')).body;
  const hash = doc?.widget?.approval?.hash || doc?.approval?.hash || doc?.widget?.grant?.hash || doc?.grant?.hash;
  if (check('the server says what it asks for', !!hash, doc)) {
    const r = await post('/api/widgets/grant', { id: 'probe', hash });
    check('approved', r?.ok, r);
    await T.until('it stands again', (s) => stands(s, 'probe'));
    await sleep(500);
    await press('Write a line');
    await sleep(600);
    let lines = ''; try { lines = readFileSync(join(own, 'notes.jsonl'), 'utf8'); } catch { /* not written */ }
    check('approved, the same press writes', lines.trim().split('\n').length === 1 && lines.includes('1') && !of(await T.state(), 'probe')?.refused, { lines, s: !!s });
  }
}

// ─── Still ───
const calm = async () => { await T.mouse('move', 5, 990); await T.ui('toasts-clear'); await T.settle(1200, 9000); };
await calm();
{
  const d = await drawn(() => sleep(3000));
  check('a widget that shows draws nothing for 3 s', d.frames === 0 && !Object.keys(d.parts).length, d);
}
// The first play button is the long tone's: left of its title.
const row = async () => { const b = await T.ui('find', 'Play'); return b; };
{
  const b = await row();
  check('a play button is on the screen', b?.ok, b);
  await T.mouse('click', b.x + b.w / 2, b.y + b.h / 2);
  await T.until('it plays', (s) => of(s, 'probe')?.playing);
  await calm();
  const d = await drawn(() => sleep(3000));
  check('playing, its own row alone is drawn, at most four times a second', Object.keys(d.parts).every((k) => ['nw:audio', 'nw:view', 'nw:body'].includes(k)) && d.parts['nw:audio'] >= 3 && d.parts['nw:audio'] <= 13 && d.frames <= 13, d);
  await T.snap(AREA, 'playing-native');
  // Another page in its place: the sound goes on, and nothing of it is drawn.
  await T.ui('gallery', 'card');
  await T.until('hidden, it plays on', (s) => of(s, 'probe')?.playing && of(s, 'probe')?.onScreen === 0);
  await calm();
  const h = await drawn(() => sleep(3000));
  check('playing while hidden, it draws nothing for 3 s', h.frames === 0 && !Object.keys(h.parts).length, h);
  check('and it still plays', of(await T.state(), 'probe')?.playing);
  await show('probe');
  await T.until('back, both copies are there', (s) => stands(s, 'probe') && of(s, 'probe').playing);
  await sleep(300);
  // The one under it is of a kind that no PC client plays: said, and offered as it is.
  await T.mouse('click', b.x + b.w / 2, b.y + 44 + b.h / 2);
  await sleep(800);
  check('a sound this PC cannot play offers Download', (await T.ui('find', 'Download'))?.ok && !of(await T.state(), 'probe').playing);
  await T.snap(AREA, 'cannot-play-native');
}
// Closed: its sound ends.
{
  await mcp('widget_close', { alias: 'demo', id: 'probe' });
  await T.until('closed, its sound ends', (s) => { const w = of(s, 'probe'); return !w || (w.state === 'Ended' && !w.playing); });
  await T.snap(AREA, 'closed-native');
}

// ─── The microphone field ───
await T.ui('gallery', 'native:mics');
await sleep(600);
await T.snap(AREA, 'mic-states-native');
// The browser's recording is two fields below the PC's own.
const web = await T.ui('find', 'Play');
if (check('the recordings have a play button', web?.ok, web)) await T.mouse('click', web.x + web.w / 2, web.y + web.h / 2 + 210);
await sleep(400);
check('a recording this PC cannot play offers Download', (await T.ui('find', 'Download'))?.ok);
await T.snap(AREA, 'mic-cannot-play-native');
{
  const m = { title: 'Memo', slot: 'cell', sources: {}, view: { type: 'stack', children: [{ type: 'mic', id: 'memo', label: 'Voice memo', maxSeconds: 60 }] } };
  const r = await mcp('widget_open', { alias: 'demo', id: 'memo', title: 'Memo', slot: 'cell', manifest: m });
  check('a widget with a microphone field', r.ok !== false, r);
  await show('memo');
  await T.until('it stands at both its places', (s) => stands(s, 'memo'));
  await calm();
  await T.snap(AREA, 'mic-before-native');
  const d0 = await drawn(() => sleep(3000));
  check('waiting, it draws nothing for 3 s', d0.frames === 0, d0);
  await press('Record');
  await sleep(500);
  check('no microphone: Record stays', (await T.ui('find', 'Record'))?.ok && !(await T.ui('find', 'Done'))?.ok);
  await T.snap(AREA, 'mic-none-found-native');
  writeFileSync(MIC, wav(20));
  await press('Record');
  await sleep(700);
  check('another press records', (await T.ui('find', 'Done'))?.ok);
  await T.mouse('move', 5, 990);
  await T.snap(AREA, 'mic-recording-native');
  const d1 = await drawn(() => sleep(1000));
  check('recording, its field alone is drawn, ten times a second at most', Object.keys(d1.parts).every((k) => ['nw:mic', 'nw:view', 'nw:body'].includes(k)) && (d1.parts['nw:mic'] || 0) <= 13, d1);
  await press('Done');
  const s = await T.until('Done: it is on the server', (s) => of(s, 'memo')?.store?.memo?.ref);
  const memo = s && of(s, 'memo').store.memo;
  check('with its name, kind and length', memo?.name === 'recording.wav' && memo?.mime === 'audio/wav' && memo?.seconds >= 1 && memo?.seconds <= 5, memo);
  await calm();
  await T.snap(AREA, 'mic-recorded-native');
  await press('Play');
  await T.until('it plays, from the server', (s) => of(s, 'memo')?.playing);
  await T.until('to its end', (s) => !of(s, 'memo')?.playing);
  await press('Remove recording.wav');
  await T.until('and is taken away', (s) => of(s, 'memo')?.store && !of(s, 'memo').store.memo);
}
// The camera field (P1g) is panels.mjs's: its page is a frame of the browser
// host, whose events the desktop area's pump takes, and the gallery's window
// has no desktop area.
await T.end();
