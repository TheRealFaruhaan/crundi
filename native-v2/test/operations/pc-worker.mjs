// dabc39062f926805: the worker's part of Settings › This PC shows, by the
// driver and by a real press on the page's row in the list: the switch, its
// status, the work folder (its form has Save); another page takes it away, the client
// stays up, and the open page draws no frames while idle. A test client with
// its own config folder (lib.mjs) and the test server: never the owner's
// client or worker.
//
//   native-v2/tools/stub-server.sh 4466 &
//   CRUNDI_TEST_SERVER=http://localhost:4466 CRUNDI_TEST_PORT=4467 \
//     dbus-run-session -- xvfb-run -a -s "-screen 0 1440x900x24" node native-v2/test/operations/pc-worker.mjs
//   kill $(cat /tmp/crundi-devtest-4466/server.pid)
import * as t from '../lib.mjs';

const T = await t.begin('pc-worker');
// (The driver's find goes by the words on screen.)
const shows = async () => (await T.ui('find', 'Use this PC as a worker'))?.ok === true;

await T.ui('tab', 'settings');
const on = (id) => (s) => s.areas?.ops?.settings?.page === id && s.areas.ops.settings.pages?.[id]?.state === 'data';
await T.until('Settings loads', on('server'), 15000);
// What the first page loads by itself has answered (each answer draws once:
// real drawing, not idle drawing).
await T.until('its own loads answered', (s) => { const u = s.areas.ops.settings.pages.server; return u.body !== 'loading' && u.claude.body !== 'loading'; }, 30000);
await t.sleep(800);

// By the driver.
const o = await T.ui('ops:settings-open', 'pcworker');
t.check('its page opens by its old name (driver)', o?.ok !== false, o);
await T.until('This PC is on show', on('device'));
let up = false;
for (let i = 0; i < 25 && !up; i++) { up = await shows(); if (!up) await t.sleep(200); }
t.check('its switch shows: Use this PC as a worker', up);
// The work folder is a row (its folder as its value); a press on it opens
// its form, where Save is (the web's DS().form), and Esc leaves it.
const dirRow = await T.ui('find', 'Work folder');
t.check('its work folder shows', dirRow?.ok === true, dirRow);
if (dirRow?.ok) {
  await T.mouse('click', dirRow.x + dirRow.w / 2, dirRow.y + dirRow.h / 2);
  const f = await T.until('a press on it opens its form, Save its action', (s) => s.dialog?.title === 'Work folder' && s.dialog?.form && s.dialog?.ok === 'Save', 5000);
  t.check('…its folder in the field', f && typeof f.dialog.fields?.[0]?.value === 'string' && f.dialog.fields[0].value.length > 0, f?.dialog?.fields);
  await T.key('Escape');
  await T.until('Esc closes the form', (s) => !s.dialog, 5000);
}
t.check('the client is still up', !T.exited);
await T.settle(500, 6000);
const still = T.frames.mark();
await t.sleep(3000);
t.check('the open page draws no frames while idle', T.frames.since(still).frames === 0, T.frames.since(still));
await T.ui('ops:settings-open', 'server');
await T.until('another page takes its place', on('server'));
t.check('it is gone from the window', !(await shows()));

// By a real press on its row in the list.
const row = await T.ui('find', 'This PC');
t.check('its row is on screen', row?.ok, row);
if (row?.ok) {
  await T.mouse('click', row.x + row.w / 2, row.y + row.h / 2);
  await T.until('a press on its row opens it', on('device'));
  up = false;
  for (let i = 0; i < 25 && !up; i++) { up = await shows(); if (!up) await t.sleep(200); }
  t.check('the worker shows there', up);
  await T.snap('operations', 'settings-pc-worker');
  t.check('the client is still up after the press', !T.exited);
}

await T.end();
