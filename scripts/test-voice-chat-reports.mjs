// When Cru is told what a watched chat did (voice/chat-reports.js): several
// turns of a followed chat are one report, no turn is missed, and what is held
// outlives a restart. The clock is moved by hand; nobody real is asked.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWatchStore } from '../src/voice/watches.js';
import { createChatReports, reportWords, turnWords, shareOut, REST_MS, MAX_HOLD_MS, RETRY_MS, REPORT_TRIES, NOTE_CHARS } from '../src/voice/chat-reports.js';
import { createVoiceBrain } from '../src/voice/brain.js';

const dir = mkdtempSync(join(tmpdir(), 'crundi-chat-reports-'));
let files = 0;
let passed = 0;
const settle = async () => { for (let i = 0; i < 20; i++) await null; };

/** A clock moved by hand, and the timers on it. */
function clock(start = 1_000_000) {
  let t = start, n = 0;
  const timers = new Map();
  return {
    now: () => t,
    setTimer: (fn, ms) => { const id = ++n; timers.set(id, { fn, at: t + ms }); return id; },
    clearTimer: (id) => { timers.delete(id); },
    get timers() { return timers.size; },
    async go(ms) {
      const end = t + ms;
      for (;;) {
        const next = [...timers.entries()].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
        if (!next) break;
        t = Math.max(t, next[1].at); timers.delete(next[0]); next[1].fn(); await settle();
      }
      t = end; await settle();
    },
  };
}

/** The store, the reports and a stand-in for Cru: sent holds what she was told. */
function rig({ file = join(dir, `w${++files}.json`), c = clock(), cru = null } = {}) {
  const store = createWatchStore({ file });
  const x = { c, store, file, sent: [], working: new Set(), jobs: new Set(), tries: [] };
  x.reports = createChatReports({
    store, now: c.now, setTimer: c.setTimer, clearTimer: c.clearTimer,
    working: (id) => x.working.has(id), atOnce: (id) => x.jobs.has(id),
    deliver: async (id, take, o) => {
      x.tries.push(o.last);
      if (x.cru) { const r = await x.cru(id, take, o); if (r) return r; }
      const h = take();
      if (h) x.sent.push({ id, at: c.now(), turns: h.turns.map((t) => t.text), more: h.more, asks: h.asks.map((a) => a.what), said: h.said, words: reportWords(h) });
      return { ok: true };
    },
  });
  x.cru = cru;
  x.end = (id, text) => { x.working.delete(id); return x.reports.turnEnded(id, text); };
  return x;
}
const saved = (file) => JSON.parse(readFileSync(file, 'utf-8'));
const test = async (name, fn) => { try { await fn(); passed++; } catch (e) { console.error(`FAILED: ${name}`); throw e; } };

try {
  // ─── 1. Held until the chat rests ───
  await test('three short turns of a followed chat are one report, 30 s after the last', async () => {
    const x = rig(); x.store.watch('f', 'API', 'shop', { follow: true });
    x.end('f', 'one'); await x.c.go(20_000);
    x.end('f', 'two'); await x.c.go(20_000);
    x.end('f', 'three'); await x.c.go(REST_MS - 1);
    assert.equal(x.sent.length, 0);
    await x.c.go(1);
    assert.equal(x.sent.length, 1);
    assert.deepEqual(x.sent[0].turns, ['one', 'two', 'three']);
    assert.match(x.sent[0].words.note, /^the "API" chat in shop has finished 3 turns, one after another\..*1\) "one" 2\) "two" 3\) "three".*one piece of news/);
    assert.equal(x.sent[0].words.line, 'API in shop has finished 3 turns.');
    await x.c.go(MAX_HOLD_MS);
    assert.equal(x.sent.length, 1, 'told once');
    assert.equal(x.c.timers, 0, 'no timer while nothing is held');
    assert.equal(saved(x.file).f.held, undefined);
  });
  await test('one turn alone is said as before, after the rest', async () => {
    const x = rig(); x.store.watch('f', 'API', 'shop', { follow: true });
    x.end('f', 'tests pass'); await x.c.go(REST_MS);
    assert.equal(x.sent[0].words.note, 'the "API" chat in shop has finished its turn. Its last message: "tests pass"');
  });
  await test('a turn that starts in the 30 s keeps it waiting for its end', async () => {
    const x = rig(); x.store.watch('f', 'API', 'shop', { follow: true });
    x.end('f', 'one'); await x.c.go(10_000);
    x.working.add('f'); await x.c.go(100_000);
    assert.equal(x.sent.length, 0);
    x.end('f', 'two'); await x.c.go(REST_MS - 1); assert.equal(x.sent.length, 0);
    await x.c.go(1); assert.deepEqual(x.sent.map((s) => s.turns), [['one', 'two']]);
  });
  await test('5 minutes after the first held turn it goes, the chat working or not', async () => {
    const x = rig(); x.store.watch('f', 'API', 'shop', { follow: true });
    const t0 = x.c.now();
    x.end('f', 'one'); x.working.add('f'); await x.c.go(MAX_HOLD_MS - 1); assert.equal(x.sent.length, 0);
    await x.c.go(1); assert.equal(x.sent.length, 1); assert.equal(x.sent[0].at - t0, MAX_HOLD_MS);
    // Turns that keep coming, 20 s apart: the same.
    const y = rig(); y.store.watch('f', 'API', 'shop', { follow: true });
    const t1 = y.c.now();
    for (let i = 0; i < 16; i++) { y.end('f', `t${i}`); await y.c.go(20_000); }
    assert.equal(y.sent.length, 1); assert.equal(y.sent[0].at - t1, MAX_HOLD_MS);
    await y.c.go(REST_MS);
    assert.deepEqual(y.sent.flatMap((s) => s.turns), Array.from({ length: 16 }, (_, i) => `t${i}`), 'every turn once, in order');
  });
  await test('two chats are held each on its own', async () => {
    const x = rig(); x.store.watch('a', 'A', 'p', { follow: true }); x.store.watch('b', 'B', 'p', { follow: true });
    x.end('a', 'a1'); await x.c.go(10_000); x.end('b', 'b1'); await x.c.go(REST_MS);
    assert.deepEqual(x.sent.map((s) => [s.id, s.turns]), [['a', ['a1']], ['b', ['b1']]]);
    assert.equal(x.end('nobody', 'x'), false); await x.c.go(MAX_HOLD_MS); assert.equal(x.sent.length, 2);
  });

  // ─── 2. The words of every turn ───
  await test('what a turn said is its own, never the turn before’s', () => {
    const said = (text) => ({ kind: 'assistant-text', text });
    const over = { kind: 'result', subtype: 'success' };
    assert.equal(turnWords([said('first'), said('last\n of  one'), over]), 'last of one');
    assert.equal(turnWords([said('old'), over, { kind: 'tool' }, over]), '', 'a turn that said nothing');
    assert.equal(turnWords([said('old'), over, said('before the question')], { ended: false }), 'before the question');
    assert.equal(turnWords([said('old'), over, { kind: 'tool' }], { ended: false }), '');
    assert.equal(turnWords([said('half'), { kind: 'result', subtype: 'error', isError: true, text: 'This turn failed: no network' }]), 'half (This turn failed: no network)');
    assert.equal(turnWords([said('x'.repeat(5000)), over]).length, NOTE_CHARS);
    assert.equal(turnWords(undefined), '');
  });
  await test('long turns share the room evenly, short ones stay whole', () => {
    const [a, b, c] = shareOut(['x'.repeat(4000), 'short', 'y'.repeat(4000)]);
    assert.equal(b, 'short'); assert.ok(Math.abs(a.length - c.length) <= 1); assert.ok(a.endsWith('…'));
    assert.ok(a.length + b.length + c.length <= NOTE_CHARS && a.length > 700);
    assert.equal(shareOut(['z'.repeat(NOTE_CHARS)])[0], 'z'.repeat(NOTE_CHARS));
  });
  await test('too many turns: the oldest are counted, and it says so', async () => {
    const x = rig(); x.store.watch('f', 'API', 'shop', { follow: true });
    for (let i = 1; i <= 40; i++) x.end('f', `turn number ${i} ${'w'.repeat(200)}`);
    await x.c.go(REST_MS);
    const { note, line, detail } = x.sent[0].words;
    assert.match(line, /finished 40 turns/);
    assert.match(note, /the first 15 are not quoted here, there were too many; read_chat has them/);
    assert.match(note, / 16\) "turn number 16 /); assert.match(note, / 40\) "turn number 40 /);
    assert.match(detail, /^\(15 earlier not shown\)\n16\) turn number 16/);
    assert.ok(note.length < NOTE_CHARS + 700, `a note of ${note.length}`);
  });
  await test('a turn that said nothing is still counted, a closed chat is named so', () => {
    const w = reportWords({ title: 'A', project: 'p', turns: [{ text: 'one' }, { text: '' }], gone: true });
    assert.match(w.note, /finished 2 turns.*2\) \(it said nothing\) The chat is no longer open\./);
    assert.match(reportWords({ title: 'A', project: 'p', turns: [{ text: 'one' }], busy: true }).note, /It is working again already\.$/);
  });

  // ─── 3. A question takes the held turns with it ───
  await test('a question goes at once, with the turns before it, and nothing twice', async () => {
    const x = rig(); x.store.watch('f', 'API', 'shop', { follow: true });
    x.end('f', 'one'); await x.c.go(5000); x.end('f', 'two'); await x.c.go(5000);
    x.reports.asked('f', 'asks "Which port?"', { ids: ['p1'], text: 'I need a port.' }); await x.c.go(0);
    assert.equal(x.sent.length, 1);
    assert.deepEqual([x.sent[0].turns, x.sent[0].asks], [['one', 'two'], ['asks "Which port?"']]);
    assert.match(x.sent[0].words.note, /is waiting on the owner: asks "Which port\?"\. Its last message: "I need a port\." Before that it finished 2 turns\. .*1\) "one" 2\) "two"/);
    assert.match(x.sent[0].words.line, /is waiting on the owner: asks "Which port\?"\.$/);
    await x.c.go(MAX_HOLD_MS); assert.equal(x.sent.length, 1);
    x.end('f', 'three'); await x.c.go(REST_MS); assert.deepEqual(x.sent[1].turns, ['three']); assert.deepEqual(x.sent[1].asks, []);
  });
  await test('a question alone reads as before; one nobody waits on any more says so', () => {
    const q = { title: 'A', project: 'p', asks: [{ what: 'wants to run ls' }], said: 'Let me look.' };
    assert.equal(reportWords(q).note, 'the "A" chat in p is waiting on the owner: wants to run ls. Its last message: "Let me look."');
    assert.match(reportWords({ ...q, asks: [{ what: 'wants to run ls', open: false }] }).note, /was waiting on the owner \(nobody waits/);
    assert.match(reportWords({ ...q, turns: [{ text: 'done' }] }).note, /Before that it finished a turn, saying: "done"\./);
  });

  // ─── 4. Nothing lost: a restart, a busy Cru ───
  await test('what was held when the server stopped is told after it, once', async () => {
    const x = rig(); x.store.watch('f', 'API', 'shop', { follow: true });
    x.end('f', 'one'); await x.c.go(5000); x.end('f', 'two');
    x.reports.stop();
    x.end('f', 'ended while stopping');
    await x.c.go(MAX_HOLD_MS); assert.equal(x.sent.length, 0);
    const y = rig({ file: x.file }); y.reports.resume();
    await y.c.go(REST_MS);
    assert.deepEqual(y.sent.map((s) => s.turns), [['one', 'two', 'ended while stopping']]);
    assert.equal(y.sent[0].words.line, 'API in shop has finished 3 turns.');
    const z = rig({ file: x.file }); z.reports.resume(); await z.c.go(MAX_HOLD_MS);
    assert.equal(z.sent.length, 0, 'once'); assert.equal(z.store.get('f').follow, true, 'still followed');
  });
  await test('a one-turn watch’s report outlives a stop before it was told', async () => {
    const x = rig({ cru: () => new Promise(() => {}) });   // Cru never got to answer
    x.store.watch('a', 'Once', 'p'); x.end('a', 'built'); await x.c.go(0);
    assert.equal(x.tries.length, 1); assert.equal(x.store.has('a'), false);
    const y = rig({ file: x.file }); assert.equal(y.store.has('a'), false, 'not watched again');
    y.reports.resume(); await y.c.go(REST_MS);
    assert.deepEqual(y.sent.map((s) => [s.id, s.turns, s.words.line]), [['a', ['built'], 'Once in p has finished its turn.']]);
    assert.deepEqual(saved(x.file), {});
  });
  await test('Cru busy: newer turns join the report that waits, in order', async () => {
    let free = false;
    const x = rig({ cru: () => (free ? null : { ok: false, busy: true }) });
    x.store.watch('f', 'API', 'shop', { follow: true });
    x.end('f', 'one'); await x.c.go(REST_MS); assert.equal(x.tries.length, 1);
    x.end('f', 'two'); free = true;
    await x.c.go(REST_MS);
    assert.deepEqual(x.sent.map((s) => s.turns), [['one', 'two']]);
  });
  await test('a turn that ends while the report waits in her queue joins it; one after she began is the next', async () => {
    let open; let begin;
    const x = rig({ cru: async (id, take) => {
      if (x.tries.length > 1) return null;
      await new Promise((ok) => { open = ok; });
      x.first = take().turns.map((t) => t.text);
      await new Promise((ok) => { begin = ok; });
      return { ok: true };
    } });
    x.store.watch('f', 'API', 'shop', { follow: true });
    x.end('f', 'one'); await x.c.go(REST_MS);
    x.end('f', 'two'); open(); await settle();
    assert.deepEqual(x.first, ['one', 'two']);
    x.end('f', 'three');
    assert.equal(saved(x.file).f.held.turns.length, 3, 'on disk until she has told it');
    begin(); await settle();
    assert.deepEqual(saved(x.file).f.held.turns.map((t) => t.text), ['three']);
    await x.c.go(REST_MS);
    assert.deepEqual(x.sent.map((s) => s.turns), [['three']]);
  });
  await test('counting out old turns while she tells keeps the sum right', async () => {
    let done;
    const x = rig({ cru: async (id, take) => { if (x.tries.length > 1) return null; x.first = take().turns.length; await new Promise((ok) => { done = ok; }); return { ok: true }; } });
    x.store.watch('f', 'API', 'shop', { follow: true });
    for (let i = 0; i < 10; i++) x.end('f', `a${i}`);
    await x.c.go(REST_MS); assert.equal(x.first, 10);
    for (let i = 0; i < 40; i++) x.end('f', `b${i}`);
    done(); await settle(); await x.c.go(MAX_HOLD_MS);
    assert.equal(x.sent[0].turns.length + x.sent[0].more, 40); assert.equal(x.sent[0].turns.at(-1), 'b39');
  });
  await test('a failure is tried again; the last try is a plain report', async () => {
    const x = rig({ cru: (id, take, { last }) => { if (last) return null; take(); throw new Error('no answer'); } });
    x.store.watch('a', 'Once', 'p'); x.end('a', 'built');
    await x.c.go(RETRY_MS * REPORT_TRIES);
    assert.deepEqual(x.tries, [...Array(REPORT_TRIES).fill(false), true]);
    assert.deepEqual(x.sent.map((s) => s.turns), [['built']]);
  });
  await test('kid mode (wait) is no try: a step waits for its end, however long', async () => {
    let kid = true;
    const x = rig({ cru: () => (kid ? { ok: false, busy: true, wait: true } : null) });
    x.jobs.add('j'); x.store.watch('j', 'Job', 'p', { follow: true }); x.end('j', 'step');
    await x.c.go(60 * 60_000); assert.equal(x.sent.length, 0); assert.ok(x.tries.every((last) => !last));
    kid = false; await x.c.go(RETRY_MS); assert.deepEqual(x.sent.map((s) => s.turns), [['step']]);
  });

  // ─── 5. At once, dropped, closed ───
  await test('a chat watched for one turn and a job of hers are told at once', async () => {
    const x = rig(); x.jobs.add('j');
    x.store.watch('a', 'Once', 'p'); x.store.watch('j', 'Job', 'p', { follow: true });
    x.end('a', 'built'); x.end('j', 'step'); await x.c.go(0);
    assert.deepEqual(x.sent.map((s) => s.turns), [['built'], ['step']]);
    assert.equal(x.end('a', 'again'), false, 'only the one turn');
  });
  await test('a job’s step that ends while she handles the last one is told right after it, not held', async () => {
    let done;
    const x = rig({ cru: async (id, take) => { if (x.tries.length > 1) return null; take(); await new Promise((ok) => { done = ok; }); return { ok: true }; } });
    x.jobs.add('j'); x.store.watch('j', 'Job', 'p', { follow: true });
    x.end('j', 's1'); await x.c.go(0); x.end('j', 's2'); done(); await settle(); await x.c.go(0);
    assert.deepEqual(x.sent.map((s) => s.turns), [['s2']]);
  });
  await test('following switched off drops what is held, in her queue too', async () => {
    const x = rig(); x.store.watch('f', 'API', 'shop', { follow: true });
    x.end('f', 'one'); x.store.unwatch('f'); x.reports.drop('f');
    await x.c.go(MAX_HOLD_MS); assert.equal(x.sent.length, 0); assert.deepEqual(saved(x.file), {}); assert.equal(x.c.timers, 0);
    let open;
    const y = rig({ cru: async (id, take) => { await new Promise((ok) => { open = ok; }); y.got = take(); return { ok: true }; } });
    y.store.watch('f', 'API', 'shop', { follow: true }); y.end('f', 'one'); await y.c.go(REST_MS);
    y.store.unwatch('f'); y.reports.drop('f'); open(); await settle();
    assert.equal(y.got, null); await y.c.go(MAX_HOLD_MS); assert.equal(y.tries.length, 1);
  });
  await test('a chat closed while something is held is still reported, under its name', async () => {
    const x = rig(); x.store.watch('f', 'API', 'shop', { follow: true });
    x.end('f', 'one');   // closed now: nothing works, nothing is listed; the held words are all there is
    await x.c.go(REST_MS); assert.match(x.sent[0].words.note, /^the "API" chat in shop has finished its turn\. Its last message: "one"/);
  });

  // ─── The brain asks for the words when the report's turn comes ───
  await test('the brain: a note made when its turn comes, dropped when no longer wanted', async () => {
    const asked = []; let free;
    const agent = {
      turn: () => new Promise((ok) => { free = () => ok({ ok: true, speak: 'yes' }); }),
      report: async (note, o) => { asked.push([note, !!o.wake]); return { ok: true, speak: 'told' }; },
    };
    const brain = createVoiceBrain({ api: agent, settings: { getSettings: () => ({ brain: 'api' }) } });
    let words = 'one turn';
    const owner = brain.turn('hello');
    const a = brain.report(() => ({ note: words })), b = brain.report(() => null), c = brain.report(() => ({ note: 'a step', wake: true })), d = brain.report('plain', { wake: true });
    words = 'two turns'; free(); await owner;
    assert.equal((await a).speak, 'told'); assert.deepEqual(await b, { ok: true, dropped: true }); await c; await d;
    assert.deepEqual(asked, [['two turns', false], ['a step', true], ['plain', true]]);
  });

  await test('a broken or half-written held entry never stops the start', async () => {
    const { writeFileSync } = await import('node:fs');
    const file = join(dir, 'odd.json');
    writeFileSync(file, JSON.stringify({ a: { title: 'A', project: 'p', follow: true, held: { turns: 'x', asks: null } }, b: { title: 'B', project: 'p', ended: true, held: { turns: [{ text: 'b1' }] } }, c: null }));
    const x = rig({ file }); x.reports.resume(); await x.c.go(REST_MS);
    assert.deepEqual(x.sent.map((s) => [s.id, s.turns]), [['b', ['b1']]]); assert.equal(x.store.get('a').follow, true);
  });

  console.log(`voice chat reports: ${passed} passed`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
