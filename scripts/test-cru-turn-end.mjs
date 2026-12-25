#!/usr/bin/env node
/**
 * test-cru-turn-end.mjs — a turn of Cru's always ends (18 Dec, the owner's early look at phone width: after the reply
 * had arrived and showed in full, the header stayed on Thinking, the typing dots went on under the reply and the
 * turn's Workings row kept its spinner, until Cru was closed and opened again).
 *
 * The real app/vendor/crundi-voice.js runs here in a vm, in the stand-in page of cru-vm-page.mjs (no browser: it runs
 * on Windows too), with a stand-in server whose turn answers when the test says. It replays the orders the events really come
 * in and checks the end state each time: the state word and data-st leave Thinking, the typing dots go, the Workings
 * row is the finished one (chevron, the final count, no spinner), and the frame loop stops.
 *   - the steps (SSE voice-step) before the answer;
 *   - a step's end that comes after the answer;
 *   - an answer with no steps;
 *   - two turns back to back (the first one's late step does not touch the second);
 *   - signs of speech with no words (noise, Cru's own cue heard back) never hold the answer for ever;
 *   - an answer whose response was lost: asked again (same requestId) when the line comes back;
 *   - an answer that comes while a line of the turn (say_now) is being said: held for it, and that hold capped too;
 *   - a turn cancelled from elsewhere while this screen still thinks: back to listening, "Cancelled.";
 *   - the network gone on the way (fetch's TypeError, a gateway's 502): held and asked again, the error only after;
 *   - voice not usable here (no Deepgram key, the month's limit reached): Unavailable, never Listening; a typed turn
 *     still shows Thinking.
 * And the written detail (the answer's show, under its spoken speak) is folded to one row, opened in place, in the
 * chat view and the voice view (18 Dec, the owner: a long list ran on under the reply).
 * Run: node scripts/test-cru-turn-end.mjs
 */
import { page, deferredTurns, openCru, type, sleep } from './cru-vm-page.mjs';

let failed = 0;
const ok = (c, l, d) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (c || !d ? '' : '\n      ' + d)); if (!c) failed++; };

/** What the screen shows now. */
function screen(p) {
  const S = p.V._test.peek();
  if (!S) return null;
  const html = S.ov.querySelector('.crv-msgs').innerHTML;
  const wk = [...html.matchAll(/<div class="crv-wk">([\s\S]*?)<\/button>/g)].map((m) => m[1]);
  return {
    phase: S.phase, st: S.ov.getAttribute('data-st'), word: S.ov.querySelector('.crv-st').textContent,
    dots: html.includes('crv-typing'), spin: wk.some((w) => w.includes('ds-spin')), rows: wk.map((w) => (/class="crv-wk__n">([^<]*)</.exec(w) || [])[1] || ''),
    chevron: wk.length ? wk.every((w) => !w.includes('ds-spin')) : null, html,
  };
}
const ended = (s) => s && s.phase !== 'think' && s.st !== 'think' && s.word !== 'Thinking' && !s.dots && !s.spin;
const step = (p, id, i, end) => p.V.step(end ? { requestId: id, i, ok: end.ok !== false, ms: end.ms || 40 } : { requestId: id, i, tool: 'workbench_overview', what: 'Looking at the workbench' });
const answer = (speak, workings) => ({ ok: true, speak, show: '', media: [], updates: [], workings: workings || [] });
const W1 = [{ tool: 'workbench_overview', what: 'Looking at the workbench', ok: true, ms: 40 }];

// ─── 1. Steps before the answer ───
{
  const T = deferredTurns(), p = page({ turn: T.turn });
  await openCru(p);
  ok(p.V._test.peek() && p.V._test.peek().kb, 'Cru opens (keyboard mode, no Deepgram here)');
  await type(p, 'Hello. What is up?');
  const id = T.asked[0] && T.asked[0].body.requestId;
  ok(!!id && screen(p).phase === 'think' && screen(p).dots, 'a typed turn: Thinking, the typing dots');
  step(p, id, 0); await sleep(5);
  ok(screen(p).spin && screen(p).rows[0] === '1 step', 'its step: the Workings row runs, a spinner and 1 step', JSON.stringify(screen(p).rows));
  step(p, id, 0, { ms: 40 }); await sleep(5);
  T.asked[0].resolve(answer('Good afternoon, Sir. It is quiet.', W1)); await sleep(30);
  const s = screen(p);
  // (No Deepgram key on this stand-in server: listening there is typing only, so the header says Unavailable; F73.)
  ok(ended(s) && s.phase === 'listen' && s.word === 'Unavailable' && s.st === 'problem', 'answered: the state leaves Thinking (Unavailable here: no Deepgram key), the dots go', JSON.stringify({ phase: s.phase, st: s.st, word: s.word, dots: s.dots }));
  ok(s.chevron === true && s.rows[0] === '1 step', 'and the Workings row is the finished one: the chevron, 1 step', JSON.stringify(s.rows));
  ok((await p.frames(120)) === 0, 'and the frame loop stops (nothing drawn while idle)');
  p.V.close();
}

// ─── 2. A step's end after the answer (and an older server: no workings in the answer) ───
{
  const T = deferredTurns(), p = page({ turn: T.turn });
  await openCru(p); await type(p, 'Is the Demo chat waiting on me?');
  const id = T.asked[0].body.requestId;
  step(p, id, 0); step(p, id, 1); step(p, id, 0, { ms: 30 }); await sleep(5);
  T.asked[0].resolve({ ok: true, speak: 'Yes, Sir.', show: '' }); await sleep(30);
  let s = screen(p);
  ok(ended(s) && s.chevron === true && s.rows[0] === '2 steps', 'the answer before its last step\'s end: finished at once, 2 steps, no spinner', JSON.stringify({ phase: s.phase, rows: s.rows, spin: s.spin }));
  step(p, id, 1, { ms: 900 }); await sleep(5);
  s = screen(p);
  ok(ended(s) && s.chevron === true && s.rows[0] === '2 steps', 'that step\'s end coming after: nothing comes back to life', JSON.stringify({ phase: s.phase, rows: s.rows, spin: s.spin }));
  ok((await p.frames(120)) === 0, 'and nothing is drawn');
  p.V.close();
}

// ─── 3. An answer with no steps ───
{
  const T = deferredTurns(), p = page({ turn: T.turn });
  await openCru(p); await type(p, 'Thanks.');
  T.asked[0].resolve(answer('You are welcome, Sir.')); await sleep(30);
  const s = screen(p);
  ok(ended(s) && s.rows.length === 0, 'no steps: Listening, no dots, no Workings row', JSON.stringify({ phase: s.phase, rows: s.rows, dots: s.dots }));
  ok((await p.frames(120)) === 0, 'and the frame loop stops');
  p.V.close();
}

// ─── 4. Two turns back to back ───
{
  const T = deferredTurns(), p = page({ turn: T.turn });
  await openCru(p); await type(p, 'First question');
  const id1 = T.asked[0].body.requestId;
  step(p, id1, 0); await sleep(5);
  T.asked[0].resolve(answer('First answer.', W1)); await sleep(20);
  await type(p, 'Second question');
  const id2 = T.asked[1] && T.asked[1].body.requestId;
  ok(!!id2 && id2 !== id1 && screen(p).phase === 'think' && screen(p).dots, 'the second turn: Thinking again, its own request');
  // The first turn's step end, late: it touches neither turn.
  step(p, id1, 0, { ms: 20 }); step(p, id2, 0); await sleep(5);
  let s = screen(p);
  ok(s.rows.length === 2 && s.rows[0] === '1 step' && s.rows[1] === '1 step' && /crv-wk__h[^>]*>(?:(?!ds-spin)[\s\S])*?Workings/.test(s.html), 'the first row stays finished while the second runs', JSON.stringify(s.rows));
  T.asked[1].resolve(answer('Second answer.', W1)); await sleep(30);
  s = screen(p);
  ok(ended(s) && s.chevron === true && s.rows.join() === '1 step,1 step', 'both answered: Listening, two finished rows, no dots', JSON.stringify({ phase: s.phase, rows: s.rows, dots: s.dots }));
  ok((await p.frames(120)) === 0, 'and the frame loop stops');
  p.V.close();
}

// ─── 5. Signs of speech with no words never hold the answer for ever ───
{
  const T = deferredTurns(), p = page({ turn: T.turn });
  await openCru(p); await type(p, 'What is on the board?');
  const S = p.V._test.peek();
  // Deepgram's "speech started" keeps coming (a television, Cru's own cue heard back), no words ever.
  const noise = () => p.sockets.forEach((w) => w.onmessage && w.onmessage({ data: JSON.stringify({ type: 'speech' }) }));
  noise();
  T.asked[0].resolve(answer('Two cards in progress, Sir.')); await sleep(30);
  ok(screen(p).phase === 'think' && S.heldReply, 'the answer waits a moment while there is a sign he is talking');
  // The sign again and again, the clock moved on past the hold's limit.
  const realNow = Date.now; let shift = 0;
  p.win.Date.now = () => realNow() + shift;
  try {
    for (let k = 0; k < 6; k++) { shift += 2000; noise(); S.quietTimer && clearTimeout(S.quietTimer); p.V._test.whenQuiet(); await sleep(5); }
  } finally { p.win.Date.now = realNow; }
  const s = screen(p);
  ok(ended(s) && !S.heldReply, 'noise with no words: the answer goes anyway (Listening, no dots)', JSON.stringify({ phase: s.phase, held: !!S.heldReply }));
  const st = {};
  ok(p.V._test.shownLevel({ frames: 99, talking: true }, false, 0.5, 1000, st) === 0.5 && st.shownAt === 1000 && st.speechAt === undefined, 'the drawn level keeps its own time: the speech detector never counts as "he is talking"');
  p.V.close();
}

// ─── 6. A lost response: asked again when the line comes back ───
{
  const T = deferredTurns(), p = page({ turn: T.turn });
  await openCru(p); await type(p, 'Anything new?');
  const S = p.V._test.peek(), id = T.asked[0].body.requestId;
  step(p, id, 0); step(p, id, 0, { ms: 50 }); await sleep(5);
  // The response never comes back (a phone changing networks). The line back, a while later: the same request again.
  S.req.at -= 5000;
  S.onOnline();
  await sleep(5);
  ok(T.asked.length === 2 && T.asked[1].body.requestId === id, 'the network back: the same request is sent again (the server gives a resend the same answer)', String(T.asked.length));
  T.asked[1].resolve(answer('Nothing new, Sir.', W1)); await sleep(30);
  let s = screen(p);
  ok(ended(s) && s.chevron === true && s.rows[0] === '1 step', 'its answer ends the turn: Listening, the finished row', JSON.stringify({ phase: s.phase, rows: s.rows }));
  // The first response turns up after all: not applied twice.
  const msgs = S.msgs.length;
  T.asked[0].resolve(answer('Nothing new, Sir.', W1)); await sleep(30);
  s = screen(p);
  ok(ended(s) && S.msgs.length === msgs, 'the first response, late after all: nothing applied twice');
  S.onOnline(); await sleep(5);
  ok(T.asked.length === 2, 'and with no turn waiting, the line back asks nothing');
  p.V.close();
}

// ─── 7. The written detail: folded under the spoken reply, opened in place (chat view and voice view) ───
{
  const T = deferredTurns(), p = page({ turn: T.turn });
  await openCru(p); await type(p, 'Hacker News top three?');
  const S = p.V._test.peek(), id = T.asked[0].body.requestId;
  const LIST = 'Hacker News top 3 (points | title):\n- 1513 | Bill C-22\n- 1408 | Mistral 5 Nano and Flash\n- 945 | Goodbye Electron';
  T.asked[0].resolve({ ok: true, speak: 'The biggest story is a Canadian bill, Sir.', show: LIST, workings: W1 }); await sleep(30);
  let s = screen(p);
  const row = /<button type="button" class="crv-wk__h crv-dt" data-dt="([^"]+)" aria-expanded="false">[\s\S]*?<span>Details<\/span><span class="crv-wk__n">3 items<\/span><\/button>/.exec(s.html);
  ok(ended(s) && !!row && s.html.includes('The biggest story is a Canadian bill') && !s.html.includes('Mistral 5 Nano'), 'chat view: the spoken reply in full, the detail folded to one row (Details, 3 items)', s.html.slice(-600));
  const tap = (sel, key) => ({ stopPropagation() {}, target: { closest: (q) => (q === sel ? { getAttribute: () => key } : null) } });
  S.ov.querySelector('.crv-msgs').onclick(tap('[data-dt]', row && row[1])); await sleep(5);
  s = screen(p);
  ok(/aria-expanded="true"[\s\S]*?Details[\s\S]*?<div class="d">[\s\S]*Mistral 5 Nano/.test(s.html), 'a tap opens it in place, under the row');
  S.ov.querySelector('.crv-msgs').onclick(tap('[data-dt]', row && row[1])); await sleep(5);
  ok(!screen(p).html.includes('Mistral 5 Nano'), 'and folds it again');
  // The voice view (the reply and its detail under the field).
  const d = S.ov.querySelector('.crv-detail');
  ok(!d.hidden && /crv-dt[\s\S]*Details[\s\S]*3 items/.test(d.innerHTML) && !d.innerHTML.includes('crv-detail__b'), 'voice view: the same folded row under the reply');
  d.onclick({ stopPropagation() {}, target: { closest: () => ({}) } }); await sleep(5);
  ok(/aria-expanded="true"/.test(d.innerHTML) && /crv-detail__b[\s\S]*Mistral 5 Nano/.test(d.innerHTML), 'a tap opens it in place');
  ok(p.V._test.detailCount('one line') === '1 line' && p.V._test.detailCount('a\nb\nc') === '3 lines' && p.V._test.detailCount('Top:\n1. a\n2) b') === '2 items' && p.V._test.detailCount('\u2022 a\n\u2022 b\n\u2022 c\n\u2022 d') === '4 items', 'how long: items for a list (-, *, \u2022, 1. or 1)), else lines');
  // Nothing said with it: the detail is the answer, shown open.
  await type(p, 'Show me the list only');
  T.asked[1].resolve({ ok: true, speak: '', show: LIST }); await sleep(30);
  s = screen(p);
  ok((s.html.match(/class="d">/g) || []).length === 1 && /Mistral 5 Nano/.test(s.html.slice(s.html.lastIndexOf('crv-m cru'))), 'a written answer with nothing said is shown open, no row', s.html.slice(-400));
  p.V.close();
}

// ─── 8. The answer while a line of the turn is said (say_now): held for the line, then capped as every hold ───
{
  const T = deferredTurns(), p = page({ turn: T.turn });
  await openCru(p); await type(p, 'Check the server and tell me as you go');
  const S = p.V._test.peek();
  // A line of this turn being said (as sayLine leaves it).
  S.phase = 'speak'; S.midTurn = S.turn; S.updId = 'u1'; S.speaking = true;
  T.asked[0].resolve(answer('All good, Sir.')); await sleep(30);
  ok(S.phase === 'speak' && !!S.heldReply, 'the answer waits while the line is said');
  // A sign he is talking just as the line ends (no words with it), and signs again and again after.
  const noise = () => p.say({ type: 'speech' });
  S.speechAt = Date.now();
  p.V._test.afterSpeech(); await sleep(5);
  ok(S.phase === 'think' && !!S.heldReply && S.heldAt > 0, 'the line said: the held answer has its hold time (the cap counts from here)', JSON.stringify({ phase: S.phase, heldAt: S.heldAt }));
  const realNow = Date.now; let shift = 0;
  p.win.Date.now = () => realNow() + shift;
  try {
    for (let k = 0; k < 6; k++) { shift += 2000; noise(); S.quietTimer && clearTimeout(S.quietTimer); p.V._test.whenQuiet(); await sleep(5); }
  } finally { p.win.Date.now = realNow; }
  const s = screen(p);
  ok(ended(s) && !S.heldReply && S.reply === 'All good, Sir.', 'past the cap the answer goes: Listening, the reply shown', JSON.stringify({ phase: s.phase, held: !!S.heldReply, reply: S.reply }));
  p.V.close();
}

// ─── 9. Cancelled from elsewhere while this screen still thinks ───
{
  const T = deferredTurns(), p = page({ turn: T.turn });
  await openCru(p); await type(p, 'Deploy the site');
  const S = p.V._test.peek(), id = T.asked[0].body.requestId;
  step(p, id, 0); await sleep(5);
  T.asked[0].resolve({ ok: true, cancelled: true, acted: ['Looked at the workbench'] }); await sleep(30);
  const s = screen(p);
  ok(ended(s) && s.phase === 'listen' && S.req.done === true, 'a cancelled answer while thinking ends the turn: Listening, no dots, no spinner', JSON.stringify({ phase: s.phase, dots: s.dots, spin: s.spin, done: S.req.done }));
  ok(S.notice === 'Cancelled. Already done: Looked at the workbench.', 'and says it was cancelled, with what was already done', S.notice);
  ok((await p.frames(120)) === 0, 'and nothing is drawn');
  p.V.close();
}

// ─── 10. The network gone on the way: held, asked again, the error only when that fails too ───
// Real timers (5 ms between tries): each step waits for what it expects, up to a second, never a fixed sleep, so a
// loaded or slow machine (Windows CI) does not lose a try.
{
  const T = deferredTurns(), p = page({ turn: T.turn });
  const tries = p.V._test.NET_TRIES_MS, kept = tries.slice();
  /** Waits until cond() is true, up to ms; true when it came. */
  const until = async (cond, ms = 1000) => { const end = Date.now() + ms; while (!cond()) { if (Date.now() > end) return false; await sleep(2); } return true; };
  tries.splice(0, tries.length, 5, 5, 5);
  try {
    await openCru(p); await type(p, 'What is new?');
    const S = p.V._test.peek(), id = T.asked[0].body.requestId;
    T.asked[0].reject(new TypeError('Failed to fetch')); await sleep(0);
    ok(screen(p).phase === 'think' && !S.notice, 'a network error: still Thinking, no error shown', JSON.stringify({ phase: screen(p).phase, notice: S.notice }));
    await until(() => T.asked.length >= 2);
    ok(T.asked.length === 2 && T.asked[1].body.requestId === id, 'asked again a moment later (the same request)', String(T.asked.length));
    if (T.asked[1]) T.asked[1].resolve(answer('Nothing new, Sir.'));
    await until(() => ended(screen(p)));
    ok(ended(screen(p)) && S.reply === 'Nothing new, Sir.' && !S.notice, 'its answer ends the turn as usual');
    // Every try lost: then the error, and the turn ends.
    await type(p, 'And now?');
    const n0 = T.asked.length;
    T.asked[n0 - 1].reject(new TypeError('Failed to fetch'));
    for (let k = 0; k < 3; k++) { if (!(await until(() => T.asked.length > n0 + k))) break; T.asked[n0 + k].reject(new TypeError('Failed to fetch')); }
    await until(() => ended(screen(p)) && !!S.notice);
    const s = screen(p);
    ok(T.asked.length === n0 + 3 && ended(s) && S.notice === 'Could not reach the server', 'all three tries lost: the error, and back to listening', JSON.stringify({ asked: T.asked.length - n0, phase: s.phase, notice: S.notice }));
    // Lost: Resend, by his words and in the voice view; the same request again, its answer in its place.
    const V = p.V._test, lost = S.msgs[S.msgs.length - 1], count = S.msgs.length, lostId = T.asked[n0 - 1].body.requestId;
    const chat = () => S.ov.querySelector('.crv-msgs').innerHTML, again = S.ov.querySelector('.crv-words .crv-again');
    V.render();
    ok(lost.said === 'And now?' && !!lost.lost && chat().includes('data-resend="' + lostId + '"') && again.hidden === false, 'a lost turn offers Resend, in the conversation and in the voice view', JSON.stringify({ said: lost.said, lost: !!lost.lost, hidden: again.hidden }));
    ok(chat().split('Could not reach the server').length === 2, 'the error is said once in the conversation, by his words', String(chat().split('Could not reach the server').length - 1));
    const n9 = T.asked.length;
    V.resendLost(S.lost);
    ok(T.asked.length === n9 + 1 && T.asked[n9].body.requestId === lostId && screen(p).phase === 'think' && !S.notice && again.hidden === true && !chat().includes('data-resend'), 'Resend: the same request again, Thinking, the error gone', JSON.stringify({ asked: T.asked.length - n9, phase: screen(p).phase }));
    V.resendLost(lost.lost); ok(T.asked.length === n9 + 1, 'and not twice at once');
    if (T.asked[n9]) T.asked[n9].resolve(answer('Still nothing, Sir.'));
    await until(() => ended(screen(p)));
    ok(ended(screen(p)) && S.msgs.length === count && lost.speak === 'Still nothing, Sir.' && !lost.lost && S.reply === 'Still nothing, Sir.', 'its answer comes in its place', JSON.stringify({ n: S.msgs.length - count, speak: lost.speak }));
    // A gateway's 502 (the tunnel, not Cru) is a lost response too.
    await type(p, 'Once more');
    const n1 = T.asked.length;
    T.asked[n1 - 1].resolve({ ok: false, error: 'HTTP 502' });
    await until(() => T.asked.length > n1);
    ok(T.asked.length === n1 + 1 && screen(p).phase === 'think', 'a 502 from the way there: asked again, still Thinking', String(T.asked.length - n1));
    if (T.asked[n1]) {
      T.asked[n1].resolve(answer('Here, Sir.'));
      await until(() => ended(screen(p)));
    }
    ok(!!T.asked[n1] && ended(screen(p)) && S.reply === 'Here, Sir.', 'and its answer ends the turn');
  } finally { tries.splice(0, tries.length, ...kept); }
  p.V.close();
}

// ─── 10b. What the voice view says while she listens, and that her voice is off (24 Dec) ───
{
  const p = page({}); await openCru(p);
  const S = p.V._test.peek(), q = (s) => S.ov.querySelector(s);
  S.phase = 'listen'; S.heard = 'when does the last boat leave'; p.V._test.render();
  ok(q('.crv-ht').textContent === '“when does the last boat leave”' && q('.crv-q').hidden === true, 'the words heard while she listens show once, never as queued', q('.crv-q').textContent);
  S.phase = 'think'; S.asked = 'one'; S.heard = 'one two'; S.pending = 'two'; p.V._test.render();
  ok(q('.crv-q').hidden === false && /two/.test(q('.crv-q').textContent), 'what is said while she thinks is still queued in sight');
  S.phase = 'listen'; S.pending = ''; S.voiceOff = false; p.V._test.render();
  ok(q('.crv-voff').hidden === true, 'her voice on: no mark in the header');
  p.V._test.voiceOff(true);
  ok(q('.crv-voff').hidden === false && S.voiceOff === true, 'her voice off: the header shows it, the menu closed');
  p.V._test.voiceOff(false);
  p.V.close();
}

// ─── 11. A step's icon by its kind (the Android app's CruChat.icon) ───
{
  const p = page({});
  const I = p.V._test.stepIcon;
  const cases = { '': 'more', kanban_add_task: 'kanban', run_command: 'terminal', web_search: 'search', browser_navigate: 'globe', memory_read: 'book', schedule_add: 'clock', say_now: 'message-square', show_image: 'image', show_card: 'kanban', service_control: 'server', write_file: 'file-text', workbench_overview: 'tool', read_file: 'file-text' };
  const bad = Object.entries(cases).filter(([t, i]) => I(t) !== i).map(([t, i]) => t + ' -> ' + I(t) + ' (not ' + i + ')');
  ok(bad.length === 0, 'step icons: the first kind that matches, as on the phone', bad.join('; '));
}

// ─── 12. Voice not usable (no Deepgram key, or the month's limit reached): Unavailable, not Listening (F73) ───
{
  const cases = [
    ['no Deepgram key', {}],
    ['the month\'s Deepgram limit reached', { deepgramKeySet: true, deepgramLimitReached: true }],
  ];
  for (const [what, settings] of cases) {
    const T = deferredTurns(), p = page({ turn: T.turn, settings });
    await openCru(p);
    const S = p.V._test.peek();
    let s = screen(p);
    ok(S.kb && s.phase === 'listen' && s.word === 'Unavailable' && s.st === 'problem', what + ': keyboard mode, the header says Unavailable in the problem tone', JSON.stringify({ kb: S.kb, phase: s.phase, word: s.word, st: s.st }));
    await type(p, 'Anything new?');
    s = screen(p);
    ok(s.phase === 'think' && s.word === 'Thinking' && s.st === 'think', what + ': a typed turn still shows Thinking', JSON.stringify({ word: s.word, st: s.st }));
    T.asked[0].resolve(answer('Nothing new, Sir.')); await sleep(30);
    s = screen(p);
    ok(s.phase === 'listen' && s.word === 'Unavailable' && s.st === 'problem', what + ': answered, Unavailable again', JSON.stringify({ word: s.word, st: s.st }));
    p.V.close();
  }
  // Voice set up, keyboard mode chosen: the mic is stopped, so the header says Ready, never Listening (owner, 18 Dec).
  const p = page({ voice: true, seed: { crundi_cru_keyboard: '1' } });
  await openCru(p);
  const s = screen(p);
  ok(p.V._test.peek().kb && s.word === 'Ready' && s.st === 'listen', 'voice set up, typing by choice: Ready', JSON.stringify({ word: s.word, st: s.st }));
  const tone = p.V._test.micTone;
  ok(tone({ phase: 'speak', settings: {} }) === 'ready' && tone({ phase: 'listen', kid: true, settings: {} }) === 'ready' && tone({ phase: 'listen' }) === 'ready', 'speaking, the kid screen, settings not loaded yet: no Unavailable from this');
  p.V.close();
}

console.log(failed ? '\n' + failed + ' FAILED' : '\nAll passed');
process.exit(failed ? 1 : 0);
