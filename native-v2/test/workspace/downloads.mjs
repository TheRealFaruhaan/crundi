// The one Download and Open, end to end against a fresh test server, with
// no browser host (CRUNDI_NO_BROWSER): a PDF says it cannot be shown here,
// with Open and Download, from the first one; Open fetches it with the
// sign-in into the client's private folder (0700) and no address with the
// sign-in goes to the system; a script, by its name or by its first line,
// is saved where asked and never opened; Download's row in the tray (its
// words, Show in folder), a failure in words, and the tray gone again.
//
//   tools/stub-server.sh 4500
//   CRUNDI_TEST_SERVER=http://127.0.0.1:4500 CRUNDI_TEST_PORT=4505 NATIVE_BIN=… dbus-run-session -- xvfb-run -a -s "-screen 0 1440x900x24" node test/workspace/downloads.mjs

import * as t from '../lib.mjs';
import { mkdirSync, rmSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';

process.env.CRUNDI_NO_BROWSER = '1';
const T = await t.begin('downloads');
const M = (s) => s.workspace.media, V = (s) => s.mediaArea?.viewer, DL = (s) => s.downloads;
const act = (n, ...a) => T.ui(`workspace:${n}`, ...a), mine = (n, ...a) => T.ui(`media:${n}`, ...a);
const snap = (f) => T.snap('workspace', f);
const card = (s, name) => M(s).cards.find((c) => c.name === name);
const post = (path, body) => T.api.http('POST', path, body);
const send = (name, text) => post('/api/media/upload', { name, data: Buffer.from(text).toString('base64'), project: 'demo' });
const scratch = join(T.OUT, 'scratch-dl');
rmSync(scratch, { recursive: true, force: true }); mkdirSync(scratch, { recursive: true });
const last = (s) => DL(s).rows.at(-1);

const pdf = '%PDF-1.4\n% an invented page\n', script = '#!/bin/sh\necho invented\n';
await send('report.pdf', pdf);
await send('run.sh', script);
await send('notes.txt', script);
await send('plain.csv', 'a,b\n1,2\n');
await T.ui('tab', 'media');
let s = await T.until('the four are listed', (s) => M(s).state === 'ok' && ['report.pdf', 'run.sh', 'notes.txt', 'plain.csv'].every((n) => card(s, n)));
const id = (n) => card(s, n).id;

// ─── A PDF with no browser: the words and Open, the first time ───
await act('media-open', id('report.pdf'));
s = await T.until('the first PDF says it cannot be shown here, with Open', (s) => V(s)?.name === 'report.pdf' && V(s).stage === 'none' && V(s).open === true);
t.check('Open and Download are on the screen', (await T.ui('find', 'Open'))?.ok && (await T.ui('find', 'Download'))?.ok);
await snap('viewer-no-browser');
await mine('viewer-open');
s = await T.until('Open fetches it into the private folder', (s) => DL(s).opened && basename(DL(s).opened) === 'report.pdf' && !DL(s).rows.some((r) => r.state === 'going'));
const opened = DL(s).opened, folder = dirname(dirname(opened));
t.check('…what the server has', readFileSync(opened, 'utf8') === pdf);
t.check('…in a folder for this person alone', process.platform === 'win32' || (statSync(folder).mode & 0o777) === 0o700, (statSync(folder).mode & 0o777).toString(8));
const urls = join(T.configDir, 'open-url.txt');
t.check('no address with the sign-in went to the system', !existsSync(urls) || !readFileSync(urls, 'utf8').includes('token='));

// ─── A script is saved, never opened ───
for (const [name, why] of [['run.sh', 'by its name'], ['notes.txt', 'by its first line']]) {
  const to = join(scratch, name);
  await act('pick-next', to);
  await act('media-open', id(name));
  await T.until(`${name}: in the viewer`, (s) => V(s)?.name === name);
  await mine('viewer-open');
  s = await T.until(`${name}, a script ${why}: saved where asked`, (s) => existsSync(to) && last(s)?.state === 'saved', 8000);
  t.check(`…and not opened`, DL(s).opened === opened && !existsSync(join(dirname(opened), name)), DL(s));
  t.check('…it says why', s.toast.includes('is a program or a script'), s.toast);
}

// ─── Download: its row, Show in folder ───
const to = join(scratch, 'plain.csv');
await act('pick-next', to);
await act('media-open', id('plain.csv'));
await T.until('plain.csv in the viewer', (s) => V(s)?.name === 'plain.csv');
await mine('viewer-download');
s = await T.until('Download: saved where asked, and its row says so', (s) => existsSync(to) && last(s)?.state === 'saved' && last(s).words === 'Saved, 8 B');
t.check('…what the server has', readFileSync(to, 'utf8') === 'a,b\n1,2\n');
t.check('…no part is left', !existsSync(to + '.part'));
t.check('…Show in folder is there', (await T.ui('find', 'Show in folder'))?.ok);
await snap('downloads-saved');
await T.ui('downloads:dl-show', String(last(s).n));
await T.until('…and shows that file', (s) => DL(s).shown === to);
await mine('viewer-close');

// ─── A failure in words ───
const gone = join(scratch, 'gone.csv');
await act('pick-next', gone);
await T.ui('downloads:dl-save', '/api/media/raw/not-there?download=1', 'gone.csv');
s = await T.until('a file no longer there: the row says so', (s) => last(s)?.state === 'failed' && last(s).words.startsWith('Download failed: '), 8000);
t.check('…and nothing is left of it', !existsSync(gone) && !existsSync(gone + '.part'), last(s));
await snap('downloads-failed');
await T.until('the rows go by themselves', (s) => DL(s).rows.length === 0, 12000);
{
  await T.settle();
  const r0 = (await T.state()).renders;
  await t.sleep(2000);
  const r1 = (await T.state()).renders;
  t.check('with no row the tray draws nothing', r1.downloads === r0.downloads, { r0: r0.downloads, r1: r1.downloads });
}

rmSync(folder, { recursive: true, force: true });
rmSync(scratch, { recursive: true, force: true });
await T.end();
