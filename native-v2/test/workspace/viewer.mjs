// The viewer's sounds and pages, end to end against a fresh test server,
// once with the browser host and once without (CRUNDI_NO_BROWSER=1): a sound
// this PC plays is the sound card either way (it plays, pauses, seeks, ends);
// a WebM it cannot play is the browser's page with the host, and without it
// "This file cannot be shown here" with Download; a PDF is a page with the
// host and the words with Open and Download without it. The shell's two
// hooks (the sound host's "no page" and the pages' "live") both stand.
//
//   tools/stub-server.sh 4850
//   CRUNDI_TEST_SERVER=http://127.0.0.1:4850 CRUNDI_TEST_PORT=4851 NATIVE_BIN=… dbus-run-session -- xvfb-run -a -s "-screen 0 1440x900x24" node test/workspace/viewer.mjs
//   CRUNDI_NO_BROWSER=1 …the same on another fresh server
//
// Nothing is heard: under the driver the player's speaker is the silent one.

import * as t from '../lib.mjs';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const host = !process.env.CRUNDI_NO_BROWSER;
const T = await t.begin(host ? 'viewer' : 'viewer-bare');
const M = (s) => s.workspace.media, A = (s) => s.mediaArea, V = (s) => s.mediaArea?.viewer, S = (s) => s.mediaArea?.sound;
const act = (n, ...a) => T.ui(`workspace:${n}`, ...a), mine = (n, ...a) => T.ui(`media:${n}`, ...a);
const card = (s, name) => M(s).cards.find((c) => c.name === name);
const tones = join(dirname(fileURLToPath(import.meta.url)), '../../crates/workspace/src/media/tones');
const send = (name, data) => T.api.http('POST', '/api/media/upload', { name, data: Buffer.from(data).toString('base64'), project: 'demo' });
const how = host ? 'with the browser host' : 'without it';

await send('tone.mp3', readFileSync(join(tones, 'tone.mp3')));
await send('tone.webm', readFileSync(join(tones, 'tone.webm')));
await send('report.pdf', '%PDF-1.4\n% an invented page\n');
await T.ui('tab', 'media');
let s = await T.until('the three are listed', (s) => M(s).state === 'ok' && ['tone.mp3', 'tone.webm', 'report.pdf'].every((n) => card(s, n)));
const ids = Object.fromEntries(['tone.mp3', 'tone.webm', 'report.pdf'].map((n) => [n, card(s, n).id]));
const id = (n) => ids[n];
/** The card's and the viewer's parts of the state, for a check's note. */
const seen = async () => { const x = await T.state(); return { viewer: V(x), sound: S(x) }; };

// ─── A sound this PC plays: the card, either way ───
await act('media-open', id('tone.mp3'));
s = await T.until(`tone.mp3 ${how}: the sound card, its length read`, (s) => V(s)?.name === 'tone.mp3' && V(s).stage === 'card' && S(s)?.real, 10000);
t.check('…no page beside it', !(await T.ui('find', 'Open'))?.ok, await seen());
const plays = async (what) => { const s = await T.until(what, (s) => S(s)?.look === 'pause' || S(s)?.look === 'busy', 5000); if (!s) console.log('      seen:', JSON.stringify(await seen())); return s; };
await mine('sound-play');
await plays('…Play plays it (the card shows Pause)');
await mine('sound-pause');
s = await T.until('…Pause holds it (the card shows Play)', (s) => S(s)?.look === 'play');
if (!s) console.log('      seen:', JSON.stringify(await seen()));
await mine('sound-seek', '0');
s = await T.until('…a seek to its start', (s) => S(s)?.at === '0:00');
await mine('sound-play');
await plays('…Play again');
s = await T.until('…and it plays to its end and stops there', (s) => S(s)?.look === 'play' && S(s).at === '0:00', 15000);
if (!s) console.log('      seen:', JSON.stringify(await seen()));

// ─── A WebM it cannot play ───
await act('media-open', id('tone.webm'));
if (host) {
  s = await T.until('tone.webm with the host: the browser\'s page', (s) => V(s)?.name === 'tone.webm' && V(s).stage === 'page');
  t.check('…and no sound card', !S(await T.state()));
} else {
  s = await T.until('tone.webm without the host: it says it cannot be shown here', (s) => V(s)?.name === 'tone.webm' && V(s).stage === 'none');
  t.check('…"This file cannot be shown here"', (await T.ui('find', 'This file cannot be shown here'))?.ok, await seen());
  t.check('…with Download', (await T.ui('find', 'Download'))?.ok);
}

// ─── A PDF ───
await act('media-open', id('report.pdf'));
if (host) {
  s = await T.until('report.pdf with the host: a page', (s) => V(s)?.name === 'report.pdf' && V(s).stage === 'page');
} else {
  s = await T.until('report.pdf without the host: the words, with Open', (s) => V(s)?.name === 'report.pdf' && V(s).stage === 'none' && V(s).open === true);
  t.check('…Open and Download are on the screen', (await T.ui('find', 'Open'))?.ok && (await T.ui('find', 'Download'))?.ok);
}

// ─── Closed, nothing of the sound is left ───
await act('media-open', id('tone.mp3'));
await T.until('the sound again', (s) => V(s)?.stage === 'card');
await T.key('Escape');
s = await T.until('Esc closes it, and no sound is held', (s) => !V(s) && !S(s));
{
  await T.settle();
  const f0 = T.frames.mark();
  await t.sleep(2000);
  t.check('with nothing playing the window draws nothing', T.frames.since(f0).frames === 0, T.frames.since(f0));
}

await T.end();
