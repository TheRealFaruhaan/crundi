// dabc39062f926805: Settings › This PC as a worker opens, by the driver and by
// a real press on its head, and shows its part (the switch, its status, the
// work folder and Save); it closes again, the client stays up, and the open
// section draws no frames while idle. A test client with its own config
// folder (lib.mjs) and the test server: never the owner's client or worker.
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
await T.until('Settings loads', (s) => s.areas?.ops?.settings?.state === 'data', 15000);
// What the tab loads by itself has answered (each answer draws once: real
// drawing, not idle drawing; the slowest, the server's forced update check,
// can come after a second).
const settled = (st) => st && st.server?.body !== 'checking' && st.claude?.body !== 'checking' && st.phone?.push !== 'checking';
await T.until('its own loads answered', (s) => settled(s.areas?.ops?.settings), 15000);
await t.sleep(800);

// By the driver.
const o = await T.ui('ops:settings-open', 'pcworker');
t.check('the section opens (driver)', o?.ok !== false, o);
let up = false;
for (let i = 0; i < 25 && !up; i++) { up = await shows(); if (!up) await t.sleep(200); }
t.check('its switch shows: Use this PC as a worker', up);
t.check('its work folder and Save show', (await T.ui('find', 'Save'))?.ok === true);
t.check('the client is still up', !T.exited);
await T.settle(500, 6000);
const still = T.frames.mark();
await t.sleep(1500);
t.check('the open section draws no frames while idle', T.frames.since(still).frames === 0, T.frames.since(still));
await T.ui('ops:settings-open', 'pcworker', 'false');
await t.sleep(500);
t.check('it closes again', !(await shows()));

// By a real press on its head.
const head = await T.ui('find', 'This PC as a worker');
t.check('its head is on screen', head?.ok, head);
if (head?.ok) {
  await T.mouse('click', head.x + head.w / 2, head.y + head.h / 2);
  up = false;
  for (let i = 0; i < 25 && !up; i++) { up = await shows(); if (!up) await t.sleep(200); }
  t.check('a press on its head opens it', up);
  await T.snap('operations', 'settings-pc-worker');
  t.check('the client is still up after the press', !T.exited);
}

await T.end();
