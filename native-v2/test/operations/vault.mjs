// operations.mjs's "vault" section: run(T, t) with T from t.begin('ops') (test/lib.mjs).
//
// The Secrets tab (crates/operations/src/secrets): empty, a secret added in its
// form, its value shown (a wrong lock, the right one) and copied while it is not
// shown, hidden, gone with the tab, an edit (the words alone; a new value and a
// new lock), an old lock's offer, a delete that asks, and what Claude asks for,
// answered from another tab. No value and no lock is ever in the state.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const PASS = 'open-sesame';

/** Claude asking for a secret: secret_get through the chat's MCP key (not awaited: it waits for the owner). */
export async function mcpAsk(T, t, name) {
  if (!T.secChat) {
    T.secChat = (await T.api.http('POST', '/api/ui-sessions/create', { project: 'demo', title: 'Secrets', skipPermissions: true })).body?.id;
  }
  const DATA = process.env.CRUNDI_TEST_DATA || `/tmp/crundi-devtest-${new URL(T.SERVER).port}/data`;
  const file = join(DATA, 'dev-mcp', `${T.secChat}.json`);
  const end = Date.now() + 20000;
  while (!existsSync(file) && Date.now() < end) await t.sleep(250);
  if (!existsSync(file)) return null;
  const KEY = JSON.parse(readFileSync(file, 'utf8')).mcpServers.crundi.env.CRUNDI_API_KEY;
  return fetch(T.SERVER + '/api/mcp/call', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Api-Key': KEY }, body: JSON.stringify({ tool: 'secret_get', args: { sessionId: T.secChat, alias: 'demo', name, reason: 'e2e' } }) })
    .then((r) => r.json()).catch((e) => ({ ok: false, error: String(e) }));
}

export async function run(T, t) {
  const { check } = t;
  const http = T.api.http;
  const V = (p) => p.areas.ops.vault;
  const until = (what, f, ms = 10000) => T.until(what, (p) => f(V(p), p), ms);
  const act = (...a) => T.act(...a);
  const mine = async () => (await T.mine()).vault;
  const row = (v, name) => v.secrets.find((s) => s.name === name);
  const field = (v, id) => v.form?.fields?.[id];
  // Whatever is typed or shown below: none of it may be read off the client.
  const HUSH = ['v-one', 'v-one-b', 'v-two', 'open-sesame', 'not-the-one', 'brand-new-pass', 'third-pass-1'];
  const hushed = (what, v) => check(`${what}: no value and no lock in the state`, HUSH.every((h) => !JSON.stringify(v).includes(h)), v);

  // ── Empty ──
  await T.ui('tab', 'secrets');
  let p = await until('the Secrets tab loads', (v) => v.loaded && v.error === null);
  if (p) check('empty: no secrets, nothing waits, no search', V(p).secrets.length === 0 && V(p).asks.length === 0 && V(p).count === 0 && !V(p).searches, V(p));
  await T.snap('vault-empty');

  // ── Add ──
  await act('vault-add');
  p = await until('Add opens a form', (v) => v.form?.title === 'Add a secret', 5000);
  if (p) check('its fields; Add waits', ['name', 'value', 'desc', 'new', 'new2'].every((f) => field(V(p), f)) && V(p).form.waits && V(p).form.ok === 'Add', V(p).form);
  await act('vault-add-set', 'name', 'E2E_ONE');
  await act('vault-add-set', 'desc', 'the first one');
  await act('vault-add-set', 'value', 'v-one');
  await act('vault-add-set', 'pin', 'short');
  let v = await mine();
  check('a short passphrase: the rule under it, Add waits', field(v, 'new').why === 'At least 8 characters, and not only digits.' && v.form.waits, v.form);
  await act('vault-add-set', 'pin', '12345678');
  v = await mine();
  check('digits only: the same', field(v, 'new').why !== '' && v.form.waits, v.form);
  await act('vault-add-set', 'pin', PASS);
  await act('vault-add-set', 'pin2', 'open-sesam');
  v = await mine();
  check('not the same twice: "The two do not match."', field(v, 'new').why === '' && field(v, 'new2').why === 'The two do not match.' && v.form.waits, v.form);
  await act('vault-add-set', 'pin2', PASS);
  v = await mine();
  check('the same twice: Add may be pressed', !v.form.waits && field(v, 'new2').why === '', v.form);
  hushed('the form', v);
  await T.snap('vault-add');
  await act('vault-add-save');
  p = await until('added: listed, the form gone', (v, q) => v.form === null && row(v, 'E2E_ONE') && q.toast === 'Secret added');
  if (p) check('how old it is, and no tag', row(V(p), 'E2E_ONE').age === 'today' && row(V(p), 'E2E_ONE').tag === null, V(p).secrets);
  const listed = (await http('GET', '/api/secrets')).body?.secrets || [];
  check('the server has it', listed.some((s) => s.name === 'E2E_ONE' && s.description === 'the first one'), listed);
  await http('POST', '/api/secrets', { action: 'add', name: 'E2E_TWO', description: '', value: 'v-two', pin: PASS });
  await T.ui('tab', 'workbench');
  await T.ui('tab', 'secrets');
  p = await until('back on the tab: both listed', (v) => v.secrets.length === 2);
  if (p) check('none is shown', V(p).secrets.every((s) => !s.shown), V(p).secrets);
  await T.snap('vault-list');

  // ── Copy, unseen ──
  await act('vault-copy', 'E2E_ONE');
  p = await until('Copy asks for the lock', (v) => v.form?.title === 'Copy the value', 5000);
  if (p) check('in its words', V(p).form.intro === 'Enter the passphrase of E2E_ONE.' && V(p).form.ok === 'Copy' && V(p).form.waits, V(p).form);
  await act('vault-pin-type', PASS);
  await act('vault-pin-submit');
  p = await until('the lock taken: the dialog goes', (v) => v.form === null, 10000);
  if (p) check('and nothing is shown', V(p).secrets.every((s) => !s.shown), V(p).secrets);
  check('it says "Copied"', (await T.ui('find', 'Copied')).ok === true);
  check('the clipboard has the value', (await act('vault-clipboard', 'v-one')).ok === true);

  // ── Show ──
  await act('vault-reveal', 'E2E_ONE');
  await until('the lock is asked for', (v) => v.form?.title === 'Show the value', 5000);
  await T.snap('vault-unlock');
  await act('vault-pin-type', 'not-the-one');
  await act('vault-pin-submit');
  p = await until('a wrong passphrase: the server says so, the dialog stays', (v) => v.form && !v.form.busy && field(v, 'lock').why !== '', 10000);
  if (p) { check('nothing is shown', V(p).secrets.every((s) => !s.shown)); hushed('the refusal', V(p)); }
  await act('vault-pin-type', PASS);
  await act('vault-pin-submit');
  p = await until('the right one: the value is shown', (v) => v.form === null && row(v, 'E2E_ONE')?.shown, 10000);
  if (p) { check('that one alone', !row(V(p), 'E2E_TWO').shown); hushed('a value on show', V(p)); }
  await T.snap('vault-shown');
  await act('vault-hide', 'E2E_ONE');
  await until('Hide: gone', (v) => !row(v, 'E2E_ONE').shown, 5000);
  await act('vault-reveal', 'E2E_ONE');
  await until('asked again', (v) => v.form !== null, 5000);
  await act('vault-pin-type', PASS);
  await act('vault-pin-submit');
  await until('shown again', (v) => row(v, 'E2E_ONE')?.shown, 10000);
  await T.ui('tab', 'workbench');
  await T.ui('tab', 'secrets');
  await until('the tab left: gone', (v) => v.secrets.length === 2 && v.secrets.every((s) => !s.shown), 5000);

  // ── Edit ──
  await act('vault-edit', 'E2E_ONE');
  p = await until('Edit opens', (v) => v.form?.title === 'Edit secret', 5000);
  if (p) check('no lock is asked for yet', !field(V(p), 'lock') && !field(V(p), 'new') && !V(p).form.waits, V(p).form);
  await act('vault-edit-set', 'desc', 'changed words');
  v = await mine();
  check('nor for the words alone', !field(v, 'lock') && !v.form.waits, v.form);
  await act('vault-edit-save');
  await until('saved', (v, q) => v.form === null && q.toast === 'Secret saved', 10000);
  await until('the new words are there', (v) => row(v, 'E2E_ONE')?.desc === 'changed words', 5000);
  await act('vault-edit', 'E2E_ONE');
  await until('Edit again', (v) => v.form !== null, 5000);
  await act('vault-edit-set', 'value', 'v-one-b');
  v = await mine();
  check('a new value: its lock is asked for', field(v, 'lock')?.label === 'Its passphrase now' && v.form.waits, v.form);
  await act('vault-edit-set', 'cur', 'not-the-one');
  await act('vault-edit-save');
  await until('a wrong lock: said under it, the form stays', (v) => v.form && !v.form.busy && field(v, 'lock').why !== '' && field(v, 'value').filled, 10000);
  await act('vault-edit-relock', 'true');
  await act('vault-edit-set', 'new', 'brand-new-pass');
  await act('vault-edit-set', 'new2', 'brand-new-pas');
  v = await mine();
  check('a new passphrase, not the same twice: Save waits', field(v, 'new2').why === 'The two do not match.' && v.form.waits, v.form);
  await act('vault-edit-set', 'new2', 'brand-new-pass');
  await act('vault-edit-set', 'cur', PASS);
  await act('vault-edit-save');
  await until('the value and the lock are saved', (v, q) => v.form === null && q.toast === 'Secret saved', 10000);
  const id = listed.find((s) => s.name === 'E2E_ONE')?.id;
  let rv = (await http('POST', '/api/secrets', { action: 'reveal', id, pin: 'brand-new-pass' })).body;
  check('the server has both', rv?.value === 'v-one-b', { ok: rv?.ok, error: rv?.error });

  // ── An old lock's offer ──
  await act('vault-up-offer', 'E2E_ONE', 'passphrase', 'brand-new-pass');
  p = await until('the offer', (v) => v.form?.title === 'A new lock for E2E_ONE', 5000);
  if (p) check('its words; Update waits', V(p).form.intro.startsWith('It uses an older, weaker lock.') && V(p).form.waits, V(p).form);
  await act('vault-up-set', 'new', 'third-pass-1');
  await act('vault-up-set', 'new2', 'third-pass-1');
  await act('vault-up-go');
  await until('updated', (v, q) => v.form === null && q.toast === 'Lock updated', 10000);
  rv = (await http('POST', '/api/secrets', { action: 'reveal', id, pin: 'third-pass-1' })).body;
  check('the server takes the new lock', rv?.ok === true, { error: rv?.error });

  // ── Delete ──
  await act('vault-delete', 'E2E_TWO');
  p = await T.until('Delete asks first', (q) => q.dialog?.title === 'Delete E2E_TWO?', 5000);
  await T.dialog(true);
  await until('deleted', (v) => v.secrets.length === 1, 10000);

  // ── What Claude asks for, answered from another tab ──
  await T.ui('tab', 'workbench');
  let ask = mcpAsk(T, t, 'E2E_ONE');
  p = await until('a request: counted, and over the other tab', (v) => v.asks.length === 1 && v.count === 1 && v.dock, 30000);
  if (p) {
    let a = V(p).asks[0];
    check('its card: the reason, who asks, the field', a.name === 'E2E_ONE' && !a.run && a.reason === 'e2e' && /demo/i.test(a.who) && a.field && !a.can, a);
    await T.snap('vault-dock');
    await act('vault-ask-type', '');
    await act('vault-approve', 'E2E_ONE');
    await until('nothing typed: it asks for the passphrase', (v) => v.asks[0]?.error === 'Enter the passphrase', 5000);
    await act('vault-ask-type', 'not-the-one');
    await act('vault-approve', 'E2E_ONE');
    p = await until('a wrong one: said on the card, the request waits', (v) => v.asks[0] && !v.asks[0].busy && !['', 'Enter the passphrase'].includes(v.asks[0].error), 10000);
    if (p) hushed('the card', V(p));
    await act('vault-ask-type', 'third-pass-1');
    await act('vault-approve', 'E2E_ONE');
    await until('allowed: the card and the count go', (v, q) => v.asks.length === 0 && v.count === 0 && !v.dock && q.toast === 'Allowed', 15000);
    const got = await Promise.race([ask, t.sleep(10000).then(() => null)]);
    check('Claude got the value', !!got && JSON.stringify(got).includes('v-one-b'));
    ask = mcpAsk(T, t, 'E2E_ONE');
    await until('another one', (v) => v.asks.length === 1, 30000);
    await T.ui('tab', 'secrets');
    p = await until('in the tab it is on the page, not over it', (v) => v.asks.length === 1 && !v.dock, 5000);
    await T.snap('vault-request');
    await act('vault-deny', 'E2E_ONE');
    await until('Reject: gone', (v, q) => v.asks.length === 0 && v.count === 0 && q.toast === 'Rejected', 10000);
    const denied = await Promise.race([ask, t.sleep(10000).then(() => null)]);
    check('Claude was refused', !!denied && !JSON.stringify(denied).includes('v-one-b'));
  } else check('a request reached the app (skipped the rest)', false);

  // ── The search, from eight on ──
  for (const n of [1, 2, 3, 4, 5, 6, 7]) await http('POST', '/api/secrets', { action: 'add', name: `MORE_${n}`, description: n === 3 ? 'for the lighthouse' : '', value: 'x', pin: PASS });
  await T.ui('tab', 'workbench');
  await T.ui('tab', 'secrets');
  await until('eight secrets: the search is there', (v) => v.secrets.length === 8 && v.searches, 10000);
  await act('vault-search', 'Lighthouse');
  await until('it finds by the description', (v) => v.secrets.length === 1 && v.secrets[0].name === 'MORE_3', 5000);
  await act('vault-search', '');
  await until('all again', (v) => v.secrets.length === 8, 5000);

  // ── Still ──
  await T.ui('toasts-clear');
  await t.sleep(1500);
  const drawn = async () => Object.entries((await T.state()).renders || {}).filter(([k]) => k.startsWith('vault'));
  const r0 = JSON.stringify(await drawn());
  await t.sleep(3000);
  const r1 = JSON.stringify(await drawn());
  check('3 s on the tab: nothing of it drew', r0 === r1, { r0, r1 });
}
