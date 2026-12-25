#!/usr/bin/env node
/**
 * test-cru-draft.mjs — what was typed to Cru and not sent (docs/build/redesign-5.md C1, D4): kept on this device as
 * crundi_cru_draft { v, t }, back in the field (and keyboard mode) when Cru opens, emptied when sent, carried through
 * setForm (the same field moves), never kept or cleared by the kid screen, and aged out at 30 days with the chats'
 * drafts (claude-chat.js pruneDrafts).
 *
 * The real app/vendor/crundi-voice.js runs on the stand-in page of cru-vm-page.mjs: the test types, closes, opens,
 * moves Cru between forms and sends, and reads the page's storage and the field back. Files read with CRLF normalised.
 * Run: node scripts/test-cru-draft.mjs
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { page, deferredTurns, openCru, type, sleep } from './cru-vm-page.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (...p) => readFileSync(join(root, ...p), 'utf8').replace(/\r\n/g, '\n');
let failed = 0;
const ok = (c, l, d) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (c || !d ? '' : '\n      ' + d)); if (!c) failed++; };
const KEY = 'crundi_cru_draft';
const draftOf = (p) => { const r = p.store.get(KEY); return r ? JSON.parse(r) : null; };
const field = (p) => p.V._test.peek().ov.querySelector('.crv-type');

// ─── Typed, closed, opened again: the draft comes back, in keyboard mode ───
{
  const T = deferredTurns(), p = page({ turn: T.turn, voice: true });
  await openCru(p);
  ok(p.V._test.DRAFT_KEY === KEY, 'the draft\'s key is crundi_cru_draft');
  ok(!p.V._test.peek().kb, 'voice set up and no draft: Cru opens in voice mode');
  p.V._test.peek().ov.querySelector('.crv-kbb').onclick && p.V._test.peek().ov.querySelector('.crv-kbb').onclick({ stopPropagation() {} });
  const before = Date.now();
  await type(p, 'check the logs for', false);
  const rec = draftOf(p);
  ok(rec && rec.v === 'check the logs for' && rec.t >= before && rec.t <= Date.now(), 'each change to the field is kept as { v, t } (the chats\' drafts\' shape)', JSON.stringify(rec));
  p.V.close();
  ok(draftOf(p) && draftOf(p).v === 'check the logs for', 'closing Cru keeps the draft');
  const listens = () => p.sockets.filter((w) => /\/api\/voice\/listen/.test(w.url) && !/keyboard=1/.test(w.url)).length, l0 = listens();
  await openCru(p);
  const S = p.V._test.peek();
  ok(S.kb && field(p).value === 'check the logs for', 'opened again: the draft is back in the field, in keyboard mode', JSON.stringify({ kb: S.kb, value: field(p).value }));
  ok(listens() === l0, 'and the microphone is not opened for it', String(listens() - l0));
  // Moved to another form: the same field, the same text.
  const host = p.doc.createElement('div'), inp = field(p);
  p.V.setForm('dock', host, 'chosen'); await sleep(5);
  ok(field(p) === inp && field(p).value === 'check the logs for' && p.V._test.peek().ov.parentNode === host, 'setForm moves the same field: nothing redrawn or cleared');
  // Sent: the field and the draft are emptied.
  await type(p, 'check the logs for errors');
  ok(field(p).value === '' && draftOf(p) === null, 'sent: the field and the draft are emptied');
  ok(T.asked.length === 1 && T.asked[0].body.text === 'check the logs for errors', 'and what was typed is the turn');
  p.V.close();
  // A new page, nothing kept: voice mode again.
  const kept = Object.fromEntries(p.store); delete kept.crundi_cru_keyboard;
  const q = page({ voice: true, seed: kept });
  await openCru(q);
  ok(!q.V._test.peek().kb && field(q).value === '', 'no draft left (and keyboard mode not chosen): the next open is the voice view, an empty field');
  q.V.close();
}

// ─── The kid screen never keeps one, nor clears the grown-up's ───
{
  const seed = { [KEY]: JSON.stringify({ v: 'a grown-up\'s half sentence', t: Date.now() }) };
  const T = deferredTurns(), p = page({ turn: T.turn, seed });
  await openCru(p, { kid: true });
  const S = p.V._test.peek();
  ok(S.kid && field(p).value === '', 'the kid screen opens without the grown-up\'s draft');
  await type(p, 'cats', false);
  ok(draftOf(p).v === 'a grown-up\'s half sentence', 'typing on the kid screen keeps nothing of its own');
  await type(p, 'show me cats');
  ok(draftOf(p) && draftOf(p).v === 'a grown-up\'s half sentence', 'and sending there leaves the grown-up\'s draft alone', JSON.stringify(draftOf(p)));
  p.V.close('kid-exit');
  p.V._test.peek() && p.V._test.peek().kid && p.V.kidMode && p.V.kidMode({ on: false });
}

// ─── Storage refused or unreadable ───
{
  const T = page({}).V._test;
  T.draftPut('x'); T.draftPut('');
  const bad = page({ seed: { [KEY]: 'not json' } });
  ok(bad.V._test.draftGet() === '', 'something unreadable there: no draft');
  const noV = page({ seed: { [KEY]: '{"t":1}' } });
  ok(noV.V._test.draftGet() === '', 'a record with no text: no draft');
  const p = page({});
  p.win.localStorage.getItem = () => { throw new Error('private'); };
  p.win.localStorage.setItem = () => { throw new Error('private'); };
  p.win.localStorage.removeItem = () => { throw new Error('private'); };
  let threw = false; try { p.V._test.draftPut('x'); p.V._test.draftGet(); p.V._test.draftPut(''); } catch (e) { threw = true; }
  ok(!threw, 'storage refused (private mode): nothing throws');
}

// ─── 30 days, with the chats' drafts (claude-chat.js pruneDrafts) ───
{
  const store = (seed = {}) => {
    const m = new Map(Object.entries(seed));
    return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), key: (i) => [...m.keys()][i] || null, get length() { return m.size; } };
  };
  const cc = read('app', 'vendor', 'claude-chat.js');
  const ttl = /var DRAFT_TTL_MS = [^;]+;/.exec(cc)[0];
  const prune = /function pruneDrafts\(\) \{[\s\S]*?\n  \}/.exec(cc)[0];
  const day = 24 * 60 * 60 * 1000;
  const run = (seed) => { const ls = store(seed); vm.runInNewContext(ttl + '\n' + prune + '\npruneDrafts();', { localStorage: ls, Date, JSON }); return ls; };
  const old = run({ [KEY]: JSON.stringify({ v: 'old', t: Date.now() - 31 * day }) });
  ok(old.getItem(KEY) === null, 'a draft older than 30 days goes');
  const fresh = run({ [KEY]: JSON.stringify({ v: 'fresh', t: Date.now() - 29 * day }) });
  ok(JSON.parse(fresh.getItem(KEY)).v === 'fresh', 'a newer one stays');
  const others = run({ crundi_cru_keyboard: '1', crundi_cru_chat_view: '1' });
  ok(others.getItem('crundi_cru_keyboard') === '1' && others.getItem('crundi_cru_chat_view') === '1', 'Cru\'s other keys are never touched');
}

console.log(failed ? '\n' + failed + ' FAILED' : '\nAll passed');
process.exit(failed ? 1 : 0);
