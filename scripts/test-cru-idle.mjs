#!/usr/bin/env node
/**
 * test-cru-idle.mjs — Cru draws nothing while nothing moves (docs/build/redesign-5.md C3, D10; the owner's rule:
 * a timer or animation redrawing a still screen is a blocking finding).
 *
 * The real app/vendor/crundi-voice.js runs on the stand-in page of cru-vm-page.mjs, and its frames are counted as
 * the browser would run them: once opened and settled, no frame is asked for while typing, listening at a flat
 * level, asleep, with the page hidden or with the field scrolled away; speech keeps the loop going only while it
 * lasts; under reduced motion each change of state draws one frame and no more. Its timed work (nextDue) is one
 * timeout, only when something is due. And cru.css: no endless animation but the speaking head's while Cru says
 * that reply, every :hover behind (hover: hover), the opening fade once. Files read with CRLF normalised.
 * Run: node scripts/test-cru-idle.mjs
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { page, deferredTurns, openCru, type, sleep, SRC } from './cru-vm-page.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (...p) => readFileSync(join(root, ...p), 'utf8').replace(/\r\n/g, '\n');
let failed = 0;
const ok = (c, l, d) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (c || !d ? '' : '\n      ' + d)); if (!c) failed++; };
const code = SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** Settled: the loop has stopped asking for frames (the opening cross-fade is 260 ms, about 16 frames). */
const settle = (p) => p.frames(120);
/** The voice view (the field): the chat view has none (the owner, 18 Dec). */
const VOICE_VIEW = { crundi_cru_chat_view: '0' };
/** Nothing drawn over [ms]: no frame asked for, none run. */
async function still(p, ms = 200) { const d = p.drawn(); await sleep(ms); return p.pending() === 0 && (await p.frames(5)) === 0 && p.drawn() === d; }
/** The level the field follows, as the microphone would set it, and the loop woken as the field coming into view does. */
function level(p, l) { const S = p.V._test.peek(); S.mic = l; S.micShown = l; p.fieldVisible(false); p.fieldVisible(true); }

// ─── Typing (keyboard mode): settled, then still ───
{
  const T = deferredTurns(), p = page({ turn: T.turn, seed: VOICE_VIEW });
  await openCru(p);
  ok(p.V._test.peek().kb && (await settle(p)) === 0, 'opened in keyboard mode: the opening fade plays, then the loop stops');
  ok(await still(p), 'and nothing is drawn while nothing changes');
  await type(p, 'half a thought', false);
  ok(await still(p), 'typing in the field draws no frame of the field');
  // Thinking turns the contours slowly (a live state), and the loop stops when the answer is in.
  await type(p, 'What is up?');
  ok((await p.frames(10)) > 0, 'thinking: the field moves (a live state)');
  T.asked[0].resolve({ ok: true, speak: 'Quiet, Sir.', show: '' }); await sleep(30);
  ok((await settle(p)) === 0 && (await still(p)), 'answered: the loop stops again');
  p.V.close();
}

// ─── Voice mode: listening at a flat level, speech, asleep ───
{
  const p = page({ voice: true, seed: VOICE_VIEW });
  await openCru(p);
  p.say({ type: 'ready' }); await sleep(5);
  const S = p.V._test.peek();
  ok(S.phase === 'listen' && !S.kb, 'voice mode: listening');
  ok((await settle(p)) === 0 && (await still(p)), 'listening with a flat level: no frame asked for');
  level(p, 0.3);
  ok((await p.frames(10)) > 0, 'his voice: the field follows it (frames while it lasts)');
  level(p, 0);
  ok((await settle(p)) === 0 && (await still(p)), 'quiet again: the level settles and the loop stops');
  // Below the floor (room noise) is a flat level.
  level(p, 0.01);
  ok((await settle(p)) === 0 && (await still(p)), 'room noise under the floor: still');
  // Stop listening: asleep, still.
  S.ov.querySelector('.crv-sleepb').onclick.call(S.ov.querySelector('.crv-sleepb'), { stopPropagation() {} }); await sleep(5);
  ok(S.phase === 'ended' && S.micOff, 'Stop listening: the mic sleeps');
  ok((await settle(p)) === 0 && (await still(p)), 'asleep: no frame asked for');
  ok(S.timer === 0 || S.timer === null || S.timer === undefined || S.timerAt > Date.now() + 1000, 'and no timer ticks while asleep');
  p.V.close();
}

// ─── The page hidden, the field scrolled away ───
{
  const p = page({ voice: true, seed: VOICE_VIEW });
  await openCru(p); p.say({ type: 'ready' }); await sleep(5); await settle(p);
  const S = p.V._test.peek();
  p.hide();
  S.mic = S.micShown = 0.4; p.fieldVisible(false); p.fieldVisible(true);
  ok(await still(p), 'the page hidden: his voice draws nothing');
  p.show();
  ok((await p.frames(5)) > 0, 'shown again: the field picks up where it is');
  p.fieldVisible(false);
  ok((await p.frames(5)) === 0 && (await still(p)), 'the field scrolled out of view: the loop stops, though he still talks');
  p.fieldVisible(true);
  ok((await p.frames(5)) > 0, 'back in view: it moves again');
  S.mic = S.micShown = 0; await settle(p);
  p.V.close();
}

// ─── Reduced motion: one frame per change of state ───
{
  const T = deferredTurns(), p = page({ turn: T.turn, reduced: true, seed: VOICE_VIEW });
  await openCru(p);
  ok((await settle(p)) === 0 && (await still(p)), 'reduced motion: opened and still');
  let d = p.drawn();
  await type(p, 'One thing');
  await settle(p);
  ok(p.drawn() - d === 1, 'thinking: one frame for the new state, no turning', String(p.drawn() - d));
  d = p.drawn();
  T.asked[0].resolve({ ok: true, speak: 'Done, Sir.', show: '' }); await sleep(30);
  await settle(p);
  ok(p.drawn() - d === 1, 'answered: one frame again', String(p.drawn() - d));
  ok(await still(p), 'and nothing after');
  p.V.close();
}

// ─── Closing stops everything ───
{
  const p = page({ voice: true, seed: VOICE_VIEW });
  await openCru(p); p.say({ type: 'ready' }); await sleep(5);
  level(p, 0.5); await p.frames(3);
  p.V.close();
  ok((await p.frames(5)) === 0 && (await still(p)), 'closed while moving: no frame after');
  ok(!(p.doc.listeners.visibilitychange || []).length, 'and its page listeners go with it');
}

// ─── The chat view (the owner, 18 Dec): no field, the loop for the mic's rings alone while the level moves; the usage as two bars in the header ───
{
  const now = Date.now();
  const usage = () => ({ week: { used: 40, resetsAt: new Date(now + 3 * 864e5).toISOString() }, five: { used: 70, resetsAt: new Date(now + 2 * 36e5).toISOString() } });
  // 'alone': floating on a page of Cru's own (the compact page): no top bar, so the bars stay (the owner, 22 Dec).
  for (const where of ['float', 'phone', 'dock', 'alone']) {
    const form = where === 'alone' ? 'float' : where, T = deferredTurns(), p = page({ turn: T.turn, voice: true, ds: true });
    await openCru(p, { form, usage, host: where === 'alone' ? null : p.doc.createElement('div') });
    p.say({ type: 'ready' }); await sleep(5);
    const S = p.V._test.peek();
    await settle(p);
    ok(form === 'dock' || S.chat, form + ': the chat view is on');
    level(p, 0.5);
    ok((await p.frames(5)) > 0 && /scale\(1\.\d+\)/.test(S.ov.querySelector('.crv-mic__r2').style.transform), form + ': his voice moves the mic\'s rings (frames while the level moves)', S.ov.querySelector('.crv-mic__r2').style.transform);
    S.mic = S.micShown = 0;
    ok((await settle(p)) === 0 && (await still(p)) && S.ov.querySelector('.crv-mic__r2').style.transform === '', form + ': then the level settles, the rings rest and no frame is asked for');
    ok(/if \(!chatOn\(\)\) \{ try \{ drawField\(\); \}/.test(code), form + ': the frame draws no field in the chat view (it has none)');
    S.kb = true; level(p, 0.5);
    ok((await p.frames(5)) === 0 && (await still(p)), form + ': keyboard mode (no mic on screen): his level draws nothing');
    S.kb = false; S.mic = S.micShown = 0; await settle(p);
    await type(p, 'What is up?');
    ok(S.phase === 'think' && (await p.frames(5)) === 0 && (await still(p)), form + ': thinking draws no field either');
    ok(S.ov.getAttribute('data-st') === 'think', form + ': data-st follows the state (the glow\'s colour)');
    T.asked[0].resolve({ ok: true, speak: 'Quiet, Sir.', show: '' }); await sleep(30);
    ok(S.ov.getAttribute('data-st') === 'listen', form + ': and back to listen');
    const b = S.ov.querySelector('.crv-ubars'), svg = b.querySelector('svg'), html = svg.innerHTML, W = form === 'phone' ? 56 : 64;
    const bars = (html.match(/<g class="crv-ubar" clip-path/g) || []).length, tracks = (html.match(/rx="1\.5" fill="var\(--bg3\)"/g) || []).length, ticks = (html.match(/class="crv-ubar__tick"[^>]*width="1" height="7" fill="var\(--t1\)"/g) || []).length;
    ok(b.hidden === (where === 'float' || where === 'dock') && bars === 2 && tracks === 12 && ticks === 2 && svg.getAttribute('width') === String(W) && svg.getAttribute('height') === '13', form + ': two bars ' + W + ' wide, 7 + 5 segments, a pace tick each, shown only where the workbench\'s top bar is not (' + where + ')', JSON.stringify({ hidden: b.hidden, bars, tracks, ticks, w: svg.getAttribute('width') }));
    const ys = [...html.matchAll(/<rect x="[^"]+" y="(\d+)" width="[^"]+" height="3" rx="1\.5"\/>/g)].map((m) => Number(m[1]));
    ok(ys.length === 12 && ys.slice(0, 7).every((y) => y === 2) && ys.slice(7).every((y) => y === 8), form + ': the week on top, the five hours 3 under it, 3 high');
    ok(/fill="var\(--t2\)"/.test(html), form + ': the used part drawn in the rings\' fill colour');
    ok(b.title === S.ov.querySelector('.crv-disc').title && /^Week: 40% used/.test(b.title), form + ': the rings\' title (the pace sentences)');
    ok(b.onclick === S.ov.querySelector('.crv-disc').onclick, form + ': and their click (the usage dialog)');
    p.V.close();
  }
  // No usage sample: no bars.
  const p = page({ ds: true });
  await openCru(p, { usage: () => null });
  ok(p.V._test.peek().ov.querySelector('.crv-ubars').hidden === true, 'no usage sample: the bars are hidden');
  p.V.close();
  // Back to the voice view: the field draws again.
  const q = page({ voice: true });
  await openCru(q); q.say({ type: 'ready' }); await sleep(5); await settle(q);
  const S = q.V._test.peek();
  S.ov.querySelector('.crv-chatb').onclick({ stopPropagation() {} }); await sleep(5);
  for (let i = 0; i < 200 && (S.chat || !q.pending()); i++) await sleep(10); // a busy machine is slower than any fixed wait
  ok(!S.chat && (await q.frames(3)) > 0, 'the voice view again: the field draws its state');
  await settle(q);
  ok(await still(q), 'and stops');
  q.V.close();
}

// ─── Esc on the phone closes the topmost layer only: the usage sheet over Cru first, then Cru (F81) ───
{
  const p = page({ voice: true });
  await openCru(p, { form: 'phone' });
  const esc = () => { const e = { key: 'Escape', target: p.doc.body, stopped: false, stopPropagation() { this.stopped = true; }, preventDefault() {} }; (p.listeners.keydown || []).slice().forEach((f) => f(e)); return e; };
  const q0 = p.doc.querySelector;
  p.doc.querySelector = (sel) => (sel === '.ds-sheet.is-open' ? { hidden: false } : q0(sel));
  const e1 = esc();
  ok(p.V.isOpen && !e1.stopped, 'phone, the usage sheet open over Cru: Esc is left to the sheet, and Cru stays');
  p.doc.querySelector = q0;
  esc();
  ok(!p.V.isOpen, 'the sheet gone: Esc closes Cru');
}

// ─── Timed work: one timeout, only when due ───
{
  const T = page({}).V._test, now = 1e12;
  ok(T.nextDue({ phase: 'think' }, now) === 0, 'thinking: nothing timed (the answer arrives by itself)');
  ok(T.nextDue({ phase: 'speak' }, now) === now + 1000, 'speaking: a check a second later for a stuck "Speaking"');
  ok(T.nextDue({ phase: 'listen', kid: true }, now) === 0, 'the kid screen never closes or sleeps by itself');
  const idle = { phase: 'listen', quietSince: now - 1000, settings: { screenCloseSeconds: 60 } };
  ok(T.nextDue(idle, now) === now - 1000 + T.SILENCE_MS, 'listening: next due is the mic sleeping after SILENCE_MS');
  ok(T.nextDue(Object.assign({}, idle, { kb: true }), now) === now - 1000 + 60000, 'typing (no mic): the screen closing after the owner\'s minute');
  ok(T.nextDue(Object.assign({}, idle, { kb: true, form: 'dock' }), now) === 0, 'docked and typing: nothing due (docked Cru never closes itself)');
  ok(T.nextDue({ phase: 'ended', quietSince: now, screen: { blocks: [] } }, now) === 0, 'asleep with a panel up: nothing due');
  ok(T.nextDue({ phase: 'listen', quietSince: now - 1e9, kb: true }, now) === now + 50, 'overdue: soon, never in the past');
  ok(!/setInterval\(/.test(code), 'no setInterval anywhere in Cru');
}

// ─── The compact field (the chat view's 160): cells inside it, beside the disc; rings spaced ───
{
  const T = page({}).V._test;
  ok(T.compactField(160) && !T.compactField(300) && T.contourCount(400, 160) === 6 && T.contourCount(400, 300) === 12, 'the 160 field draws 6 contour rings, a taller one 12');
  ok(T.ringGap(400, 160) >= 4 && T.ringGap(400, 300) >= 4 && T.ringGap(400, 600) <= 7, 'the rings are 4 to 7 apart');
  const p = page({});
  await openCru(p);
  const S = p.V._test.peek(), f = S.ov.querySelector('.crv-field');
  f.clientWidth = 400; f.clientHeight = 160;
  S.opts.cells = () => Array.from({ length: 12 }, (x, i) => ({ name: 'Project ' + i, kind: 'running' }));
  p.V.refresh();
  const pos = S.cellPos || [];
  const inside = pos.every((c) => c.x - 14 >= 0 && c.x + 17 <= 400 && c.y - 13 >= 0 && c.y + 10 <= 160);
  const beside = pos.every((c) => Math.abs(c.x - 200) > 52 + 14);
  ok(pos.length === 12 && inside, 'every cell and its dot inside the 160 field', JSON.stringify(pos.map((c) => [Math.round(c.x), Math.round(c.y)])));
  ok(beside, 'none above or below the disc: on its left and right arcs');
  p.V.close();
}

// ─── The stylesheet ───
{
  const css = read('src', 'design-system', 'cru.css');
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const selectors = [];
  for (const m of rules.matchAll(/([^{}]*)\{/g)) if (m[1].trim()) selectors.push(m[1].trim());
  const bad = selectors.flatMap((s) => s.split(',').map((x) => x.trim())).filter((x) => x && !/^(\.crv|\.crv-|from|to|\d+%|@property --crv-|@keyframes crv-|@media )/.test(x));
  ok(bad.length === 0, 'every selector in cru.css starts with .crv or a crv- class', bad.slice(0, 4).join(' | '));
  const inf = [...rules.matchAll(/([^{}]*)\{[^{}]*\binfinite\b[^{}]*\}/g)].map((m) => m[1].trim());
  ok(inf.length === 1 && /^\.crv-say\.is-on \.ic > :nth-child\(2\), \.crv-say\.is-on \.ic > :nth-child\(3\)$/.test(inf[0]), 'the one endless animation is the speaking head\'s waves while Cru says that reply', inf.join(' | '));
  ok(/@media \(prefers-reduced-motion: reduce\) \{ \.crv-say\.is-on \.ic > :nth-child\(2\), \.crv-say\.is-on \.ic > :nth-child\(3\) \{ animation: none; \} \}/.test(rules), 'and it stops under reduced motion');
  ok(/@media \(prefers-reduced-motion: reduce\) \{\s*\.crv, \.crv-wk__h > \.ic, \.crv-wk__s \{ transition: none; \}/.test(rules), 'reduced motion: the state colours and the controls change at once');
  ok(/\.crv\.chat:not\(\.locked\):not\(\.kid\) \.crv-field, \.crv\.crv--dock:not\(\.locked\):not\(\.kid\) \.crv-field \{ display: none; \}/.test(rules), 'the chat view (every form; docked is always one) shows no field');
  const glow = /\.crv\.chat:not\(\.locked\):not\(\.kid\) \.crv-head::before, \.crv\.crv--dock:not\(\.locked\):not\(\.kid\) \.crv-head::before \{([^}]*)\}/.exec(rules);
  ok(!!glow && /height: 96px/.test(glow[1]) && /left: 0; right: 0; top: 0/.test(glow[1]) && /radial-gradient\(ellipse 50% 96px at 50% 0, color-mix\(in srgb, var\(--crv-a\) 22%, transparent\), transparent\)/.test(glow[1]) && /z-index: -1/.test(glow[1]) && !/animation/.test(glow[1]), 'the glow: the panel\'s width, 96 high, --crv-a at 22% from the header\'s top middle, under its content, no animation');
  ok(/\.crv\[data-st="think"\] \{ --crv-a: var\(--cru-think\);/.test(rules) && /transition: --crv-a 240ms linear/.test(rules), 'its colour follows data-st and cross-fades in 240 ms (none under reduced motion, above)');
  ok(/\.crv--dock\[data-st=problem\] \.crv-hint, \.crv--dock\[data-st=offline\] \.crv-hint \{ display: none; \}/.test(rules) && rules.indexOf('.crv--dock[data-st=problem] .crv-hint') > rules.indexOf('.crv--dock.chat .crv-hint { display: block; }'), 'docked, Unavailable or Offline: no hint (no mic to hold), as the phone app');
  ok(!/\.crv-msgs \{[^}]*margin-top: auto/.test(rules), 'a short conversation starts right under the header, not anchored to the bottom (as the phone app)');
  const mk = SRC.indexOf('<div class="crv-hint">'), mc = SRC.indexOf('<div class="crv-chat">'), mb = SRC.indexOf('<div class="crv-bot">');
  ok(mc > 0 && mk > mc && mb > mk && !/\border:\s*\d/.test(rules), 'the hint (and the hold words) sit just above the bottom bar in every view: after the conversation, never reordered under the header');
  const hovers = rules.split('\n').filter((l) => /:hover/.test(l) && !/^@media \(hover: hover\)/.test(l.trim()));
  ok(hovers.length === 0, 'every :hover is inside @media (hover: hover)', hovers.length ? hovers[0].trim().slice(0, 80) : '');
  ok(/\.crv--float\.is-in, \.crv--phone\.is-in \{ animation: crv-in var\(--t-enter\) var\(--ease\); \}/.test(rules) && /ov\.addEventListener\('animationend'[^\n]*is-in/.test(SRC), 'the opening fade plays once, and its class goes when it ends');
  const kid = /var KID_CSS = ([\s\S]*?);\n  function kidCss/.exec(SRC);
  ok(kid && (kid[1].match(/infinite/g) || []).length === 1 && /\.crv\.kid \.crv-reply\.think::after\{[^}]*infinite/.test(kid[1]) && /prefers-reduced-motion: reduce/.test(kid[1]), 'kid mode: its one endless animation is the thinking dots, only while Cru thinks, not under reduced motion');
  ok(!/repeatCount="indefinite"/.test(SRC), 'the kid screen\'s break scene is still');
}

// ─── The page's frames (redesign-5.md 9.1, the shell's side) ───
{
  const p = page({});
  const host = p.doc.createElement('div');
  await openCru(p, { host, form: 'dock', formWhy: 'chosen' });
  const S = p.V._test.peek();
  ok(host.dataset.form === 'dock' && host.dataset.why === 'chosen' && S.ov.parentNode === host, 'in the page\'s frame: Cru draws into the host, and marks it with its form and why');
  ok(S.ov.querySelector('.crv-back').hidden === true, 'a page that frames Cru draws Back itself: Cru draws none there');
  ok(S.ov.getAttribute('role') === null, 'the page\'s frame is the dialog: Cru adds no role of its own there');
  p.V.close();
  ok(host.dataset.form === undefined && host.dataset.screen === undefined, 'closed: the host\'s marks are cleared');
  const q = page({});
  await openCru(q);
  ok(q.V._test.peek().ov.getAttribute('role') === 'dialog', 'no frame given (an older page): Cru is its own dialog');
  q.V.close();
  ok(/form: opts\.kid \? 'kid' : formOf\(opts\)/.test(code) && /host = kid \? null : hostEl\(opts\.host\)/.test(code), 'kid mode announces kid (the page frames nothing) and stays Cru\'s own full screen whatever host is given');
}

console.log(failed ? '\n' + failed + ' FAILED' : '\nAll passed');
process.exit(failed ? 1 : 0);
