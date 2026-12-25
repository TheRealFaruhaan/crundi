// 8ae9afae: Add Project by a real press of Add and a real Enter in a field,
// in the server's multi mode and then its single mode (the server started
// again with PROJECTS_DIR): the client stays up and the project is created
// every time; the fields are typed into (Tab to the next), as a person does.
// (The dialog read itself while it was being updated: every Add
// Project, by click or Enter, single or multi, crashed the client. The driver's
// extras-add-submit calls add() from outside the dialog, so the operations
// suite never saw it.)
//
//   native-v2/tools/stub-server.sh 4464 &
//   CRUNDI_TEST_SERVER=http://localhost:4464 CRUNDI_TEST_PORT=4465 \
//     dbus-run-session -- xvfb-run -a -s "-screen 0 1440x900x24" node native-v2/test/operations/add-project.mjs
//   kill $(cat /tmp/crundi-devtest-4464/server.pid)
import * as t from '../lib.mjs';
import { totpNow } from '../../../src/auth-password.js';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, readlinkSync, openSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const T = await t.begin('add-project');
const port = Number(new URL(T.SERVER).port);
const dir = `/tmp/crundi-devtest-${port}`;
const act = (n, ...a) => T.ui(`ops:${n}`, ...a.map(String));
const add = (st) => st.areas?.ops?.extras?.add;
const listed = async (alias) => ((await T.api.http('GET', '/api/projects')).body?.projects || []).some((p) => p.alias === alias);

/** Open the dialog, fill it (field -> text), then press Add (a click at its middle) or Enter in the focused field. */
async function addOne(what, fields, how) {
  await act('extras-add-open');
  const st = await T.until(`${what}: the dialog opens`, (s) => add(s), 5000);
  // Typed into the shared form as a person does: the first field has the
  // focus, Tab goes to the next (alias, path, name; single mode: name).
  const want = { alias: fields.alias, path: fields.path, name: fields.dname ?? fields.name };
  const form = await T.until(`${what}: the shared form, its fields`, (s) => s.dialog?.title === 'Add project' && s.dialog?.fields?.length, 5000);
  const names = (form?.dialog?.fields || []).map((f) => f.name);
  for (let i = 0; i < names.length; i++) {
    if (want[names[i]]) await T.key(want[names[i]]);
    if (i < names.length - 1) await T.key('Tab');
  }
  const typed = await T.until(`${what}: the fields hold what was typed`, (s) => (s.dialog?.fields || []).every((f) => f.value === (want[f.name] || '')), 5000);
  if (!typed) return st;
  if (how === 'click') {
    const b = await T.ui('find', 'Add');
    t.check(`${what}: the Add button is on screen`, b?.ok, b);
    await T.mouse('click', b.x + b.w / 2, b.y + b.h / 2);
  } else {
    await T.key('Enter');
  }
  return st;
}

async function created(what, alias, confirm) {
  if (confirm) {
    await T.until(`${what}: a missing folder asks "Make this folder?"`, (s) => s.dialog?.title === 'Make this folder?' && s.dialog?.ok === 'Make it', 5000);
    await T.ui('dialog-answer', 'true');
  }
  await T.until(`${what}: the dialog closes`, (s) => !add(s), 15000);
  t.check(`${what}: the client is still up`, !T.exited);
  let ok = false;
  for (let i = 0; i < 25 && !ok; i++) { ok = await listed(alias); if (!ok) await t.sleep(200); }
  t.check(`${what}: the server has the project`, ok, alias);
  await T.ui('select-project', 'demo');
  await T.until(`${what}: back on demo`, (s) => s.project === 'demo', 10000);
}

// ─── Multi mode (the test server's) ───
const cfg = (await T.api.http('GET', '/api/projects/config')).body || {};
t.check('multi mode first', cfg.mode === 'multi', cfg);
const st = await addOne('multi, Add pressed', { alias: 'Click Multi', path: `${dir}/click-multi`, dname: 'Click multi' }, 'click');
t.check('multi: the dialog in multi mode', st && add(st).single === false, st && add(st));
await created('multi, Add pressed', 'clickmulti', true);
mkdirSync(`${dir}/enter-multi`, { recursive: true });
await addOne('multi, Enter', { alias: 'Enter Multi', path: `${dir}/enter-multi` }, 'enter');
await created('multi, Enter', 'entermulti', false);

// ─── Single mode: the same server started again with PROJECTS_DIR ───
const pid = Number(readFileSync(join(dir, 'server.pid'), 'utf8'));
const argv = readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0').filter(Boolean);
const cwd = readlinkSync(`/proc/${pid}/cwd`);
const env = Object.fromEntries(readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0').filter(Boolean).map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1)]; }));
mkdirSync(`${dir}/projects`, { recursive: true });
env.PROJECTS_DIR = `${dir}/projects`;
process.kill(pid);
for (let i = 0; i < 40 && existsSync(`/proc/${pid}`); i++) await t.sleep(250);
const out = openSync(join(dir, 'server.log'), 'a');
const again = spawn(argv[0], argv.slice(1), { cwd, env, detached: true, stdio: ['ignore', out, out] });
again.unref();
writeFileSync(join(dir, 'server.pid'), String(again.pid));
let up = false;
for (let i = 0; i < 120 && !up; i++) { try { up = (await fetch(`${T.SERVER}/api/auth/methods`)).status < 500; } catch { /* not yet */ } if (!up) await t.sleep(250); }
t.check('the server is up again, in single mode', up);
// Signed in again (the API's and the client's: the client reads the mode at sign-in).
const signIn = async (f) => { for (let i = 0; i < 2; i++) { if (await f()) return true; await t.sleep(31000 - (Date.now() % 30000)); } return false; };
await signIn(async () => { const r = await T.api.http('POST', '/api/auth/password', { password: T.password, code: totpNow(T.secret) }); if (r.body?.token) T.api.setToken(r.body.token); return !!r.body?.token; });
t.check('single mode now', (await T.api.http('GET', '/api/projects/config')).body?.mode === 'single');
await T.ui('sign-out');
await T.until('signed out', (s) => !s.signedIn, 10000);
await signIn(async () => {
  await T.ui('check-server', T.SERVER);
  await T.until('the login step', (s) => s.signinStep === 'Login', 10000);
  await T.ui('sign-in-password', T.SERVER, T.password, totpNow(T.secret));
  for (let i = 0; i < 50; i++) { const s = await T.state(); if (s.signedIn && s.project === 'demo') return true; await t.sleep(200); }
  return false;
});
await T.until('signed in again, on demo', (s) => s.signedIn && s.project === 'demo', 30000);
await T.ui('usage-clock', 'off');

const s1 = await addOne('single, Add pressed', { name: 'Click Single' }, 'click');
t.check('single: the dialog in single mode', s1 && add(s1).single === true, s1 && add(s1));
await created('single, Add pressed', 'click-single', false);
await addOne('single, Enter', { name: 'Enter Single' }, 'enter');
await created('single, Enter', 'enter-single', false);
await T.end();
