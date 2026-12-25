// ─── Cru: the PC client's screen (app/vendor/crundi-voice.js), part by part ───
// Ported from native-gpui/test/desktop.mjs ("Cru: the PC client's screen…"),
// with v2's checks: Cru closed, an idle window draws nothing; open, its
// animation is capped; a change of Cru's re-renders Cru's view alone.
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { diffPixels } from '../png.mjs';

/** Pixels of a crop WxH+X+Y that differ by more than `fuzz` (0 to 1) between two PNGs; -1: one could not be read.
 *  (Node alone, as T.diff: the PC and Windows have no ImageMagick.) */
function differ(a, b, crop, fuzz) {
  try { return diffPixels(a, b, crop, fuzz); } catch (e) { console.log(`(differ: ${e.message})`); return -1; }
}

/** Renders of each counted view since `r0`. */
const delta = (r0, r1) => Object.fromEntries(Object.keys(r1 || {}).map((k) => [k, (r1[k] || 0) - ((r0 || {})[k] || 0)]).filter(([, v]) => v));

export async function run(T, t) {
  const D = T.D;
  const C = (p) => D(p).cru;
  const U = (p) => D(p).cru.ui || {};
  const dr = (p) => D(p).drawer;
  const SP = (p) => D(p).cruSpot;
  const near = (a, b) => a && b && Math.abs(a.x - b.x) < 2 && Math.abs(a.y - b.y) < 2 && Math.abs(a.w - b.w) < 2 && Math.abs(a.h - b.h) < 2;
  const snap = (f) => T.snap('desktop', f);
  const key = (text, mods, phase) => T.d.send({ cmd: 'key', text, mods, phase });
  const projDir = `/tmp/crundi-devtest-${new URL(T.SERVER).port}/proj`;
  // Projects for the field's cells.
  for (const a of ['shop', 'blog']) await T.api.http('POST', '/api/projects', { alias: a, name: a, path: `${projDir}-${a}`, create: true });
  await t.sleep(1500);

  // v2: Cru closed, nothing of Cru's draws or wakes. (On the Inbox: the workbench's empty
  // launcher pane animates by design.)
  await T.ui('tab', 'inbox');
  await t.sleep(2500);
  {
    const s0 = await T.state(); const m = T.frames.mark();
    await t.sleep(2500);
    const s1 = await T.state(); const f = T.frames.since(m);
    t.check('Cru closed: an idle window draws no frames', f.frames === 0, f);
    // (In a whole run the drawer's tabs and the browser host may still have
    // deadlines of their own, the sleep and idle-stop rules: those may pump;
    // so may the updater's first check, 8 s after the start.)
    const others = ['web', 'drawer', 'notify', 'updater', 'worker', 'kidwatch'].some((k) => D(s0).due?.[k] != null && D(s0).due[k] < 2600);
    t.check('…and Cru and "Hey Cru" have no deadline', D(s0).due?.cru == null && D(s1).due?.cru == null && D(s0).due?.wake == null && D(s1).due?.wake == null, D(s1).due);
    t.check('…and the area\'s pump does not run (unless another part fell due)', others || D(s1).pumps === D(s0).pumps, { before: D(s0).pumps, after: D(s1).pumps, due: D(s0).due, why: (D(s1).pumpWhy || []).slice(-(D(s1).pumps - D(s0).pumps || 1)) });
    t.check('…and Cru\'s view does not render', !delta(s0.renders, s1.renders).cru, delta(s0.renders, s1.renders));
  }
  await T.ui('tab', 'workbench');

  // A panel that held the keys closes (the drawer, its address field focused): the window's
  // shortcuts still work (the focus goes back to the window's root, not to nothing).
  if (!dr(await T.state()).open) await T.act('browser');
  await T.until('the drawer is open', (p) => dr(p).open && dr(p).tabs.length > 0);
  const fr = await T.act('drawer-focus');
  t.check('…its address field has the keys', fr.ok, fr);
  await T.act('drawer', 'false');
  await T.until('…the drawer closes', (p) => !dr(p).open);
  await t.sleep(500);
  await key('Space', ['ctrl'], 'down');
  await T.until('after it, Ctrl+Space still opens Cru\'s push to talk', (p) => C(p).open && C(p).ptt);
  await key('Space', ['ctrl'], 'up');
  await T.until('…let go', (p) => !C(p).ptt);
  await T.key('Escape');
  await T.until('…and Esc closes it', (p) => !C(p).open);
  await T.act('cru');
  let p = await T.until('Cru\'s screen opens from the top bar\'s mark', (p) => C(p).open && U(p).w > 0 && C(p).unavailable !== undefined);
  p = await T.until('…its settings read: a server with no Claude key says so (Unavailable)', (p) => /no Claude API key/.test(C(p).unavailable) && U(p).word === 'Unavailable' && U(p).tone === 'problem');
  // Floating (redesign-8-3.md 6.1, cru.css .crv--float): 10 in from the left under the top bar, 400 x min(600, 100vh - 60).
  t.check('…floating, 400 by 600, 10 in from the left, 52 down', U(p).form === 'float' && U(p).w === 400 && U(p).h === Math.min(600, 900 - 60) && U(p).left === 10 && U(p).top === 52, U(p));
  t.check('the header: her mark, "Cru", the state, … and close', U(p).mark && U(p).name === 'Cru' && U(p).more && U(p).close, U(p));
  p = await T.until('what she cost, for the menu: Claude and Deepgram of their budgets', (p) => /^Claude \$\d+\.\d\d(, no limit| of \$\d+(\.\d\d)?) · Deepgram \$\d+\.\d\d(, no limit| of \$\d+(\.\d\d)?)$/.test(C(p).spend || ''));
  t.check('the chat view is the default, empty: "No messages yet."', U(p).view === 'chat' && C(p).chatView && U(p).empty && U(p).bubbles === 0, U(p));
  t.check('…no hint in the chat view (as the web\'s)', U(p).hint === '', U(p).hint);
  t.check('the bar: Attach, Keyboard, the mic (56), Chat view, Stop listening', U(p).mic && U(p).micBox === 56 && !U(p).typingBox && JSON.stringify(U(p).bar) === JSON.stringify(['attach', 'keyboard', 'mic', 'chat', 'sleep']), U(p));
  {
    // C6: one gate. Open and idle (the chat view, asleep): no frame is asked for.
    await t.sleep(800);
    const m = T.frames.mark(); const s0 = await T.state();
    await t.sleep(2500);
    const f = T.frames.since(m); const s1 = await T.state();
    const r = delta(s0.renders, s1.renders);
    t.check('open and idle (chat view, asleep): still, no frames in 2.5 s', f.frames === 0 && !U(s1).animating, { f, r });
  }
  {
    // F212: the panel draws over any dialog (the web's .crv 9000 over .input-modal 210): a press
    // on the panel with a dialog open is the panel's, not the dialog's scrim (which would dismiss it).
    await T.act('test-ask');
    p = await T.until('a dialog opened under Cru\'s panel', (p) => !!p.dialog && C(p).open, 5000);
    const u = U(p);
    await t.sleep(300);
    await T.mouse('click', u.left + u.w / 2, u.top + 90);
    await t.sleep(400);
    p = await T.state();
    t.check('…a press on the panel goes to the panel: the dialog under it stays, Cru stays open', !!p.dialog && C(p).open, { dialog: p.dialog, open: C(p).open });
    await T.ui('dialog-answer', 'false');
    await T.until('…the dialog answered', (p) => !p.dialog && C(p).open, 5000);
    // (The dialog had the keys: Cru closed and opened again takes them back, as it opened first.)
    await T.act('cru');
    await T.until('…Cru closed', (p) => !C(p).open, 5000);
    await T.act('cru');
    await T.until('…and open again', (p) => C(p).open && U(p).w > 0, 5000);
  }
  await t.sleep(600);
  await snap('cru-chat-empty');

  // The … menu (drawMenu): what she cost (a note), Chat view (ticked), Cru's voice off (a switch), Compact.
  await T.act('cru-menu-open', 'true');
  p = await T.until('the … menu: Chat view, Cru\'s voice off, Compact the conversation', (p) => JSON.stringify(U(p).menuItems) === JSON.stringify(['Chat view', 'Cru\'s voice off', 'Compact the conversation']));
  await snap('cru-menu');
  await T.act('cru-menu-open', 'false');
  await T.act('cru-menu', 'compact');
  await T.until('Compact asks first', (p) => C(p).confirm);
  await T.act('cru-menu', 'compact-no');
  await T.until('…Cancel', (p) => !C(p).confirm);
  await T.act('cru-menu', 'voice-off');
  await T.until('Cru\'s voice off: its mark in the header', (p) => C(p).voiceOff && U(p).voiceOffMark);
  await T.act('cru-menu', 'voice-off');
  await T.until('…and back', (p) => !C(p).voiceOff && !U(p).voiceOffMark);

  // The conversation (Cru's history on the server): his on the right, hers across the column, a marker for the day.
  {
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(`/tmp/crundi-devtest-${new URL(T.SERVER).port}/data/voice-memory/index.db`);
    const ins = db.prepare("INSERT INTO entries (kind, at, ref, text) VALUES ('turn', ?, '', ?)");
    const now = Date.now();
    [['What is running in Demo?', 'Demo has one chat open and nothing else running. The last run listed an empty folder.'],
      ['Any services down?', 'No, Sir. No services are registered yet, so nothing is down.'],
      ['Remind me what changed today.', 'Three new projects were added: shop, blog and api-server. Nothing has run in them yet.']]
      .forEach(([s, c], i) => ins.run(now - (3 - i) * 60000, `Owner: ${s}\nCru: ${c}`));
    db.close();
  }
  await T.act('cru-history');
  p = await T.until('the chat view shows the conversation', (p) => U(p).bubbles === 6 && !U(p).empty);
  await t.sleep(600);
  await snap('cru-chat');

  // The voice view: the field (the disc with the usage rings, the contours, the projects as still cells), the note.
  await T.act('cru-menu', 'chat-view');
  p = await T.until('the voice view: the field, the mic 56', (p) => !C(p).chatView && U(p).view === 'voice' && U(p).field && U(p).micBox === 56);
  t.check('…the server\'s message under it', /no Claude API key/.test(U(p).note), U(p));
  t.check('…the hint: Say Hey Cru, or hold the mic or Ctrl Space to talk', U(p).hint === 'Say Hey Cru, or hold the mic or Ctrl Space to talk', U(p).hint);
  await t.sleep(800);
  await snap('cru-voice');

  // The header's word and the state's colours, as the web's (STATE_WORD; Ready in keyboard mode).
  const words = { listen: 'Listening', think: 'Thinking', speak: 'Speaking', waking: 'Waking', ended: 'Asleep', offline: 'Offline', problem: 'Unavailable' };
  const tones = { listen: 'listen', think: 'think', speak: 'speak', waking: 'start', ended: 'ended', offline: 'offline', problem: 'problem' };
  for (const [ph, wd] of Object.entries(words)) {
    await T.act('cru-state', ph);
    await T.until(`${ph}: "${wd}", the colours of ${tones[ph]}`, (p) => U(p).tone === tones[ph] && U(p).word === wd);
  }
  {
    // The one gate in the voice view: thinking moves (at most 30 a second), listening to silence and asleep do not.
    const still = async (what, ph, moves) => {
      await T.act('cru-state', ph);
      await t.sleep(1200);
      if (!moves) await T.settle(800, 4000);
      const m = T.frames.mark(); const s0 = await T.state();
      await t.sleep(2000);
      const f = T.frames.since(m); const s1 = await T.state();
      const r = delta(s0.renders, s1.renders);
      if (moves) t.check(`${what}: the field moves, capped (${f.frames} frames in 2 s; the field ${r['cru-field'] || 0}, Cru ${r.cru || 0}: GPUI renders a view\'s parents with it)`, f.frames > 10 && (r['cru-field'] || 0) <= 2 * 30 + 4 && (r.cru || 0) <= (r['cru-field'] || 0) + 2, { f, r });
      else t.check(`${what}: still, no frames in 2 s`, f.frames === 0 && !U(s1).animating, { f, r });
    };
    await still('thinking', 'think', true);
    await snap('cru-thinking');
    await still('listening to silence', 'listen', false);
    await still('asleep', 'ended', false);
  }

  // Hold the mic (C8): 350 ms to listen while held, 80 px away cancels, a short press is a tap.
  {
    await T.act('cru-state', 'listen');
    p = await T.until('the mic is in the bar', (p) => U(p).micAt);
    const at = U(p).micAt;
    await T.mouse('move', at.x, at.y);
    await T.mouse('down', at.x, at.y);
    p = await T.until('held: listening while held, the hint says what letting go does', (p) => U(p).hold === 'held' && C(p).ptt && U(p).hint === 'Listening while held: let go to send, slide away to cancel', 3000);
    await snap('cru-held');
    await T.mouse('move', at.x + 120, at.y - 40);
    p = await T.until('…slid 80 px away: "Let go to cancel"', (p) => U(p).hold === 'cancel' && U(p).hint === 'Let go to cancel', 3000);
    await snap('cru-slid');
    await T.act('cru-hear', 'never mind this');
    await T.mouse('up', at.x + 120, at.y - 40);
    p = await T.until('…let go there: cancelled, what was heard dropped', (p) => U(p).hold === '' && !C(p).ptt && !C(p).interim, 3000);
    const t0 = C(p).turns;
    await T.mouse('down', at.x, at.y);
    p = await T.until('held again', (p) => U(p).hold === 'held', 3000);
    await T.act('cru-hear', 'what is running');
    await T.mouse('up', at.x, at.y);
    p = await T.until('…let go on the mic: what was heard is sent', (p) => U(p).hold === '' && !C(p).ptt && C(p).turns === t0 + 1, 6000);
    await T.act('cru-state', 'listen');
    await T.mouse('down', at.x, at.y);
    await t.sleep(80);
    await T.mouse('up', at.x, at.y);
    await t.sleep(600);
    p = await T.state();
    t.check('a short press is a tap: never held', U(p).hold === '' && !C(p).ptt, { hold: U(p).hold, ptt: C(p).ptt });
    await T.mouse('down', at.x, at.y);
    await T.until('held, then Esc', (p) => U(p).hold === 'held', 3000);
    await T.key('Escape');
    p = await T.until('…Esc lets it go, cancelled; Cru stays', (p) => U(p).hold === '' && !C(p).ptt && C(p).open, 3000);
    await T.mouse('up', at.x, at.y);
  }

  // The × by the words being heard (canCancel): they go.
  await T.act('cru-state', 'listen');
  await T.act('cru-hear', 'turn on the lights');
  p = await T.until('words being heard: in quotes, with the × to cancel them', (p) => U(p).cancelX && C(p).canCancel && U(p).heard === '“turn on the lights”');
  await T.act('cru-cancel');
  await T.until('…the × takes them back', (p) => !C(p).interim && !U(p).cancelX);
  // Said while Cru thinks: queued, "Queued, answered next", taken back with the turn.
  await T.act('cru-state', 'think');
  await T.act('cru-utter', 'and the blog?');
  p = await T.until('said while Cru thinks: queued, "Queued, answered next" under the words', (p) => C(p).queued === 'and the blog?' && U(p).queuedLine === 'and the blog?' && U(p).cancelX);
  await T.act('cru-cancel');
  await T.until('…the × cancels the turn with what was queued ("Cancelled.")', (p) => !C(p).pending && C(p).phase !== 'think' && /^Cancelled/.test(C(p).notice));

  // Esc closes; Ctrl+Space held opens it to talk, let go sends what was heard.
  await T.key('Escape');
  await T.until('Esc closes it', (p) => !C(p).open);
  {
    // v2: closed again, nothing of Cru's keeps drawing.
    await T.ui('tab', 'inbox');
    await t.sleep(1500);
    await T.settle(); // (F70)
    const r0 = (await T.state()).renders;
    const m = T.frames.mark();
    await t.sleep(2000);
    const f = T.frames.since(m);
    t.check('closed: no frames', f.frames === 0, { f, drawn: delta(r0, (await T.state()).renders) });
    await T.ui('tab', 'workbench');
  }
  await key('Space', ['ctrl'], 'down');
  p = await T.until('Ctrl+Space held: Cru opens to talk (push to talk)', (p) => C(p).open && C(p).ptt && C(p).how === 'ptt');
  await t.sleep(1500);
  await T.act('cru-state', 'listen');
  await T.act('cru-hear', 'what is running in demo');
  const before = C(await T.state()).turns;
  await t.sleep(300);
  t.check('…held, nothing goes yet', C(await T.state()).turns === before);
  await key('Space', ['ctrl'], 'up');
  await T.until('…let go: what was heard goes to Cru', (p) => !C(p).ptt && C(p).turns === before + 1 && C(p).heard === 'what is running in demo', 10000);
  await T.key('Escape');
  await T.until('closed', (p) => !C(p).open);
  // The shortcut from Cru's settings (per device).
  writeFileSync(`${T.configDir}/ptt.json`, JSON.stringify({ ctrl: true, alt: true, shift: false, meta: false, key: 'k' }));
  await key('Space', ['ctrl']);
  await t.sleep(800);
  t.check('…another device shortcut: Ctrl+Space no longer opens it', !C(await T.state()).open);
  await key('k', ['ctrl', 'alt'], 'down');
  p = await T.until('…Ctrl+Alt+K held opens it', (p) => C(p).open && C(p).ptt);
  await key('k', ['ctrl', 'alt'], 'up');
  await T.until('…let go', (p) => !C(p).ptt);
  // (Cru opens in the view it was left in: the voice view.)
  p = await T.until('…the voice view\'s hint names it', (p) => !C(p).chatView && U(p).view === 'voice' && U(p).hint === 'Say Hey Cru, or hold the mic or Ctrl Alt K to talk');
  rmSync(`${T.configDir}/ptt.json`, { force: true });
  // (Let go, what is heard goes 700 ms later, pttRelease: past it before hearing more.)
  await t.sleep(1000);

  // The keyboard: the typing box only while it is on (the chat view, as the web's picture).
  await T.act('cru-menu', 'chat-view');
  await T.until('back to the chat view', (p) => C(p).chatView && U(p).view === 'chat' && U(p).bubbles > 0);
  // The chat view's faded bubbles: queued, and being heard, each with its ×.
  await T.act('cru-state', 'think');
  await T.act('cru-utter', 'what about shop');
  await T.until('queued while Cru thinks: a faded bubble, "Queued: Cru answers it next"', (p) => U(p).queuedBubble && C(p).queued === 'what about shop');
  await T.act('cru-drop', 'queued');
  await T.until('…its × drops it: never asked', (p) => !U(p).queuedBubble && !C(p).pending);
  await T.act('cru-state', 'listen');
  await T.act('cru-hear', 'hello there');
  await T.until('words being heard: a faded bubble', (p) => U(p).hearingBubble);
  await T.act('cru-drop', 'hearing');
  await T.until('…its × drops them', (p) => !U(p).hearingBubble && !C(p).interim);
  await T.act('cru-keyboard', 'true');
  p = await T.until('the keyboard on: Back to voice, Attach, the typing box and Send; "Ready"; no hint', (p) => C(p).keyboard && U(p).typingBox && !U(p).mic && U(p).hint === '' && U(p).word === 'Ready' && JSON.stringify(U(p).bar) === JSON.stringify(['voice', 'attach', 'type', 'send']));
  // C12: what is typed is kept, over a close.
  await T.key('draft for cru');
  p = await T.until('…typed', (p) => U(p).typed === 'draft for cru', 4000);
  await t.sleep(600);
  await snap('cru-keyboard');
  await T.key('Escape');
  await T.until('…closed with it unsent', (p) => !C(p).open);
  await T.act('cru');
  p = await T.until('…opened again: the draft is back in the box', (p) => C(p).open && U(p).typed === 'draft for cru', 6000);
  for (let i = 0; i < 'draft for cru'.length; i++) await T.key('Backspace');
  await T.until('…emptied', (p) => U(p).typed === '', 4000);
  {
    // v2: keyboard mode, Cru asleep (nothing moving): a change of Cru's (the … menu shown) re-renders Cru's view
    // alone, not the field or the mic, and then nothing draws.
    await T.ui('tab', 'inbox');
    await T.act('cru-state', 'ended');
    await t.sleep(3000);
    const s0 = await T.state(); const m0 = T.frames.mark();
    await t.sleep(1500);
    const s1 = await T.state();
    t.check('keyboard mode, asleep: still (no frames)', T.frames.since(m0).frames === 0, { f: T.frames.since(m0), r: delta(s0.renders, s1.renders) });
    await T.act('cru-menu-open', 'true');
    await T.until('…the … menu shows', (p) => U(p).menuItems?.length === 3);
    await t.sleep(500);
    const s2 = await T.state();
    const r = delta(s1.renders, s2.renders);
    // (The tab's root, a layout view, re-renders with any view under the Shell: GPUI marks the
    // ancestors dirty; ARCHITECTURE.md rule 3. Its cached leaves do not.)
    t.check('…it re-rendered Cru\'s view, and no other (but the tab\'s layout root)', r.cru >= 1 && Object.keys(r).every((k) => k === 'cru' || k === 'inbox'), r);
    await T.act('cru-menu-open', 'false');
    await T.ui('tab', 'workbench');
  }
  // Workings (C10): a turn's steps under his words, folded to "N steps"; the running one with its spinner.
  {
    await T.act('cru-keyboard', 'false');
    await T.act('cru-turns', JSON.stringify([{ at: Date.now() - 60000, said: 'what is on the board', speak: 'Two cards.', key: 'w1', workings: [{ tool: 'kanban_list', what: 'Read the board', ok: true, ms: 1200 }, { tool: 'web_fetch', what: 'Looked it up', ok: false, ms: 300 }] }]));
    p = await T.until('a finished turn: its Workings row, folded', (p) => U(p).workings === 1 && U(p).workingsOpen === 0, 6000);
    await T.act('cru-workings', 'w1');
    p = await T.until('…opened: a row per step', (p) => U(p).workingsOpen === 1, 4000);
    await t.sleep(400);
    await snap('cru-workings');
    await T.act('cru-workings', 'w1');
    await T.act('cru-turns', '[]');
  }
  // A kanban card, a file row… dropped on Cru: a chip, sent with the next turn as a reference (addRef).
  await T.act('cru-ref', '[Kanban  Task ID: 42]');
  await T.until('a reference dropped on Cru: a chip, its spaces folded', (p) => (C(p).refs || []).length === 1 && C(p).refs[0] === '[Kanban Task ID: 42]' && C(p).attachments === 1);
  await T.act('cru-unattach', '0');
  await T.until('…its × takes it off', (p) => C(p).attachments === 0);
  // A copied file pasted into the typing box (F156): attached as a chip with its name.
  {
    const f = `/tmp/crundi-v2-paste-${process.pid}.txt`;
    writeFileSync(f, 'pasted for Cru');
    const r = await T.act('cru-paste', f);
    t.check('a copied file pasted into the typing box is taken (not pasted as text)', r?.ok === true, r);
    const p = await T.until('…a chip with its name', (p) => (U(p).attNames || []).some((n) => n === f.split('/').pop()), 8000);
    t.check('…one attachment', C(p).attachments === 1, C(p).attachments);
    await T.act('cru-unattach', '0');
    await T.until('…its × takes it off', (p) => C(p).attachments === 0);
    rmSync(f, { force: true });
  }
  // Cru's reply cards (F156): a reply that showed a card draws it under its words.
  {
    const card = { kind: 'card', title: 'Today', blocks: [{ type: 'text', text: 'Two meetings' }] };
    await T.act('cru-turns', JSON.stringify([{ at: Date.now(), said: 'what is on today', speak: 'Here is your day.', media: [card] }]));
    const p = await T.until('a reply with a card: the card under its words', (p) => U(p).replyCards === 1 && U(p).bubbles >= 2, 6000);
    t.check('…its bubbles: mine and Cru\'s', U(p).bubbles === 2, U(p));
    await T.snap('desktop', 'cru-reply-card');
    await T.act('cru-turns', '[]');
  }
  // The chat as a list that keeps its place (C11, trial.mjs T17): at its end it follows; up the list (a real wheel)
  // "Go to the newest message" shows, a new reply lights its dot and does not pull the list down; the jump goes back.
  {
    const J = (p) => U(p).jump || {};
    const long = (i) => `Answer ${i}: ` + Array.from({ length: 6 }, (_, k) => `line ${k + 1} of a longer reply`).join('. ');
    const turns = Array.from({ length: 15 }, (_, i) => ({ at: Date.now() - (30 - i) * 60000, said: `question ${i}`, speak: long(i) }));
    await T.act('cru-turns', JSON.stringify(turns));
    let p = await T.until('a long conversation: shown at its end, no jump', (p) => U(p).bubbles === 30 && J(p).dist < 60 && J(p).shown === false, 8000);
    const at = { x: U(p).left + U(p).w / 2, y: U(p).top + U(p).h * 0.45 };
    for (let i = 0; i < 30; i++) { await T.mouse('wheel', at.x, at.y, { dy: 60 }); await t.sleep(12); }
    p = await T.until('…scrolled up: "Go to the newest message" shows', (p) => J(p).shown && !J(p).new, 5000);
    const up = J(p).dist;
    await T.act('cru-turns', JSON.stringify([...turns, { at: Date.now(), said: '', speak: 'One more thing.' }]));
    p = await T.until('…a new reply while up: the dot, the place kept', (p) => U(p).bubbles === 31 && J(p).new && J(p).dist >= up, 5000);
    const b = await T.ui('find', 'Go to the newest message');
    t.check('…the jump is on screen', b.ok, b);
    if (b.ok) {
      await T.mouse('click', b.x + b.w / 2, b.y + b.h / 2);
      await T.until('…clicked: at the newest, the button gone', (p) => J(p).dist < 60 && !J(p).shown && !J(p).new, 5000);
    }
    await T.act('cru-turns', '[]');
  }
  // show_in_crundi (the cru-ui event for this window): the tab, the project, then back.
  t.check('this window has its page id (sent with each turn)', /^pg[0-9a-z]+$/.test(C(await T.state()).page || ''));
  await T.act('cru-ui-go', JSON.stringify({ id: 'nav1', tab: 'kanban' }));
  await T.until('Cru moves the window: the Kanban tab', (p) => p.tab === 'kanban');
  await T.act('cru-ui-go', JSON.stringify({ id: 'nav2', project: 'shop', tab: 'workbench' }));
  await T.until('…another project and its workbench', (p) => p.project === 'shop' && p.tab === 'workbench');
  await T.act('cru-ui-go', JSON.stringify({ id: 'nav3', project: 'nowhere' }));
  await t.sleep(600);
  t.check('…a project not on the page: nothing moves', (await T.state()).project === 'shop');
  await T.act('cru-ui-go', JSON.stringify({ id: 'nav4', project: 'demo', tab: 'workbench' }));
  await T.until('…and back', (p) => p.project === 'demo' && p.tab === 'workbench');
  // A card (F150): the Kanban tab, the card flashed; no such card: Cru is told.
  {
    const made = (await T.api.http('POST', '/api/kanban', { project: 'demo', action: 'addTask', title: 'Cru shows this', status: 'todo' })).body;
    const card = made?.task?.id || made?.id;
    await T.act('cru-ui-go', JSON.stringify({ id: 'card1', tab: 'kanban', card }));
    const p = await T.until('show_in_crundi with a card: the Kanban tab, the card flashed', (p) => p.tab === 'kanban' && C(p).lastAck?.id === 'card1', 8000);
    t.check('…answered ok, the card in its flash', C(p).lastAck.ok === true && p.planningArea?.kanban?.flash === card, { ack: C(p).lastAck, flash: p.planningArea?.kanban?.flash });
    await T.act('cru-ui-go', JSON.stringify({ id: 'card2', tab: 'kanban', card: 'no-such-card' }));
    const q = await T.until('…a card not on the board: Cru is told', (p) => C(p).lastAck?.id === 'card2', 8000);
    t.check('…"No such card on this project\'s board"', C(q).lastAck.ok === false && /No such card/.test(C(q).lastAck.error || ''), C(q).lastAck);
    // The card with Cru's note (F191): the ring around it with the note beside it, no toast.
    await T.ui('toasts-clear');
    await T.act('cru-ui-go', JSON.stringify({ id: 'card3', tab: 'kanban', card, note: 'Your new card' }));
    const r = await T.until('…a card with a note: Cru\'s ring around it, the note beside it', (p) => C(p).lastAck?.id === 'card3' && SP(p)?.ring?.note === 'Your new card', 8000);
    const box = (r.planningArea?.kanban?.boxes?.cards || []).find((c) => c.id === card);
    t.check('…the ring is the card\'s', !!box && /Card/.test(SP(r).ring.target) && near(SP(r).ring.at, box), { ring: SP(r).ring, box });
    t.check('…and no toast', !/Cru:/.test(r.toast || ''), r.toast);
    await T.snap('desktop', 'cru-spot-card');
    await T.ui('tab', 'workbench');
  }
  // A highlight (F191): the words found on screen (the shared controls' labels), rung with the
  // note beside them; the next press anywhere takes the ring away.
  {
    await T.ui('toasts-clear');
    // The Inbox as it is before the ring (F211: the ring is an edge outside its target, the
    // target's own pixels unchanged).
    await T.ui('tab', 'inbox');
    await t.sleep(600);
    const bare = join(T.OUT, 'cru-spot-bare.png'), rung = join(T.OUT, 'cru-spot-rung.png');
    await T.d.send({ cmd: 'snapshot', path: bare });
    await T.act('cru-ui-go', JSON.stringify({ id: 'hl1', tab: 'inbox', highlight: 'Refresh', note: 'This button' }));
    const p = await T.until('show_in_crundi with a highlight: the words found', (p) => C(p).lastAck?.id === 'hl1', 8000);
    {
      await t.sleep(400);
      await T.d.send({ cmd: 'snapshot', path: rung });
      const a = SP(p)?.ring?.at;
      if (a) {
        const crop = `${Math.floor(a.w) - 2}x${Math.floor(a.h) - 2}+${Math.ceil(a.x) + 1}+${Math.ceil(a.y) + 1}`;
        // (The note's soft shadow below, 0 10px 30px, darkens it by a few percent, as on the web;
        // a fill, the old accent-dim, moves it far more.)
        const inside = differ(bare, rung, crop, 0.08);
        // ~6 px out: the 2 px edge; past it, the glow.
        const edge = T.diff(bare, rung, `${Math.floor(a.w) + 16}x4+${Math.floor(a.x) - 8}+${Math.floor(a.y) - 7}`);
        t.check('…the ring is drawn around its target, nothing over it (F211)', inside === 0 && edge > 20, { inside, edge, at: a });
      } else t.check('…the ring is drawn around its target, nothing over it (F211)', false, SP(p));
    }
    t.check('…answered found', C(p).lastAck.ok === true && C(p).lastAck.found === true, C(p).lastAck);
    t.check('…the ring around them, with the note', /Words/.test(SP(p)?.ring?.target || '') && SP(p).ring.note === 'This button' && SP(p).ring.at.w > 20, SP(p));
    t.check('…the note is not a toast', !/Cru:/.test(p.toast || ''), p.toast);
    await T.snap('desktop', 'cru-spot-words');
    await t.sleep(400);
    const a = SP(p).ring.at;
    await T.mouse('click', a.x + a.w + 60, a.y + a.h + 120);
    await T.until('…a press anywhere: the ring goes', (p) => !SP(p)?.ring, 4000);
    await T.act('cru-ui-go', JSON.stringify({ id: 'hl2', tab: 'inbox', highlight: 'words on no control here', note: 'Nothing' }));
    const q = await T.until('…words not on screen: found false', (p) => C(p).lastAck?.id === 'hl2', 8000);
    t.check('…answered not found, no ring', C(q).lastAck.ok === true && C(q).lastAck.found === false && !SP(q)?.ring, { ack: C(q).lastAck, spot: SP(q) });
    // A note with nothing to ring (only a tab): a toast, "Cru: …".
    await T.act('cru-ui-go', JSON.stringify({ id: 'hl3', tab: 'inbox', note: 'The Inbox' }));
    await T.until('…a note with no target: a toast', (p) => C(p).lastAck?.id === 'hl3' && /Cru: The Inbox/.test(p.toast || ''), 8000);
    await T.ui('tab', 'workbench');
  }
  // A chat (F201): its pane placed and focused, flashed where the workbench lays it; with a
  // note, Cru's ring around the pane and the note beside it.
  {
    await T.ui('toasts-clear');
    await T.ui('tab', 'workbench');
    await T.ui('new-chat');
    const s = await T.until('a stub live chat pane for show_in_crundi', (s) => s.chat && s.panes?.includes(`live:${s.chat}`), 30000);
    const key = `live:${s.chat}`;
    await T.ui('tab', 'inbox');
    await T.act('cru-ui-go', JSON.stringify({ id: 'ch1', tab: 'workbench', chat: s.chat }));
    const p = await T.until('show_in_crundi with a chat: the Workbench, the chat pane flashed', (p) => p.tab === 'workbench' && C(p).lastAck?.id === 'ch1' && SP(p)?.flash, 8000);
    const leaf = p.leaves?.find((l) => l.key === key);
    const f = SP(p)?.flash;
    const inLeaf = (a) => a && leaf && a.x >= leaf.x - 2 && a.y >= leaf.y - 2 && a.x + a.w <= leaf.x + leaf.w + 2 && a.y + a.h <= leaf.y + leaf.h + 2 && a.w > leaf.w / 2 && a.h > leaf.h / 2;
    t.check('…answered ok, the pane focused, the flash on its leaf', C(p).lastAck.ok === true && p.focusedPane === key && inLeaf(f), { ack: C(p).lastAck, focused: p.focusedPane, flash: f, leaf });
    const g = await T.until('…the flash goes after 2.2 s', (p) => !SP(p)?.flash, 5000);
    t.check('…and nothing rings without a note', !SP(g)?.ring, SP(g));
    await T.act('cru-ui-go', JSON.stringify({ id: 'ch2', tab: 'workbench', chat: s.chat, note: 'Your chat' }));
    const r = await T.until('…a chat with a note: Cru\'s ring around its pane, the note beside it', (p) => C(p).lastAck?.id === 'ch2' && SP(p)?.ring?.note === 'Your chat', 8000);
    t.check('…the ring is the chat pane\'s', /Chat/.test(SP(r).ring.target) && SP(r).ring.target.includes(key) && inLeaf(SP(r).ring.at), { ring: SP(r).ring, leaf: r.leaves?.find((l) => l.key === key) });
    t.check('…the note is not a toast', !/Cru:/.test(r.toast || ''), r.toast);
    await T.snap('desktop', 'cru-spot-chat');
    await t.sleep(400);
    await T.mouse('click', 4, 4);
    await T.until('…a press anywhere: the chat\'s ring goes', (p) => !SP(p)?.ring, 4000);
    await T.ui('pane-close', key);
  }
  await T.act('cru-keyboard', 'false');
  await T.until('…off needs a Deepgram key here: it says so and stays', (p) => C(p).keyboard && /Deepgram key/.test(C(p).notice));
  await T.key('Escape');
  await T.until('Esc closes it', (p) => !C(p).open);
  // Messages while she is closed, and while busy (redesign-8-3.md 5.2): one at a time, once.
  // She tells one only while she listens (the web's canTell): a brain for her here (the test
  // server's Claude stub), so she is not Unavailable. (The turn count is not checked: her
  // history comes back from the server, which never saw these driver-made messages.)
  {
    const brief = (p) => { const c = C(p || {}); return { open: c.open, phase: c.phase, reply: c.reply, reportOnly: c.reportOnly, socket: c.socket, waiting: c.newsWaiting, unavailable: c.unavailable }; };
    await T.api.http('POST', '/api/voice/settings', { brain: 'claude-code' });
    await t.sleep(1000);
    await T.act('cru-report', JSON.stringify({ speak: 'The build finished.', show: 'All 12 steps passed.' }));
    let q = await T.until('a message while closed: she opens for it, on her one socket, and shows it (keyboard mode: not said)', (p) => C(p).open && C(p).reportOnly && C(p).reply === 'The build finished.' && C(p).socket === 'keyboard' && C(p).phase === 'listen' && C(p).newsWaiting === 0, 8000);
    if (!q) console.log('  state:', JSON.stringify(brief(await T.state())));
    const opened = Date.now();
    q = await T.until('…nobody answered: she closes after 8 s', (p) => !C(p).open, 15000);
    t.check('…not before', q && Date.now() - opened >= 7000, Date.now() - opened);
    if (!q) console.log('  state:', JSON.stringify(brief(await T.state())));
    await T.act('cru-report', JSON.stringify({ speak: 'One.' }));
    await T.until('another opens her', (p) => C(p).open && C(p).reply === 'One.', 8000);
    await T.act('cru-mic');
    q = await T.until('…anything he does makes it an ordinary opening', (p) => C(p).open && !C(p).reportOnly, 4000);
    await T.act('cru-state', 'think');
    await T.act('cru-report', JSON.stringify({ speak: 'Two.' }));
    await T.act('cru-report', JSON.stringify({ speak: 'Three.' }));
    await t.sleep(600);
    q = await T.state();
    t.check('…while she thinks, they wait', C(q).newsWaiting === 2 && C(q).reply === 'One.', brief(q));
    // In order, each once: "Two." is shown on its way to "Three.".
    const seen = [];
    await T.act('cru-state', 'listen');
    for (let i = 0; i < 40 && C(q).newsWaiting !== 0; i++) { q = await T.state(); if (seen[seen.length - 1] !== C(q).reply) seen.push(C(q).reply); await t.sleep(25); }
    q = await T.until('…then one at a time, in order', (p) => C(p).newsWaiting === 0 && C(p).reply === 'Three.', 6000);
    t.check('…each once', !seen.slice(1).includes('One.') && seen.filter((s) => s === 'Three.').length <= 1, seen);
    await t.sleep(9000);
    t.check('…an ordinary opening does not close by itself', C(await T.state()).open);
    await T.key('Escape');
    await T.until('Esc closes it', (p) => !C(p).open);
  }
  // Lines she says during a turn (say_now: update on her socket), as the web's sayUpdate: a
  // spoken turn's line is said, the server told, the answer its own message after it; a typed
  // turn's line only shown. (No voice here, so "said" ends at once.)
  {
    await T.act('cru');
    await T.until('Cru open, listening (keyboard mode)', (p) => C(p).open && C(p).phase === 'listen', 8000);
    const line = async (typed, id, words) => {
      const t0 = C(await T.state()).turns;
      await T.act(typed ? 'cru-type' : 'cru-utter', 'what is running');
      const q = await T.until(`${typed ? 'a typed' : 'a spoken'} turn runs`, (p) => C(p).phase === 'think' && C(p).requestId, 8000);
      if (!q) return;
      await T.act('cru-event', JSON.stringify({ type: 'update', id, requestId: C(q).requestId, speak: words }));
      await T.act('cru-event', JSON.stringify({ type: 'update', id, requestId: C(q).requestId, speak: words }));
      const how = typed ? 'shown' : 'said';
      const r = await T.until(`…its line is ${how}, once, and the server told`, (p) => (C(p).updAcks || []).some(([i, h]) => i === id && h === how), 8000);
      if (!r) { const c = C(await T.state()); console.log('  state:', JSON.stringify({ phase: c.phase, reply: c.reply, acks: c.updAcks, requestId: c.requestId, socket: c.socket, link: c.link, notice: c.notice })); }
      t.check('…acked once', r && C(r).updAcks.filter(([i]) => i === id).length === 1, r && C(r).updAcks);
      const a = await T.until('…then the answer, as a message of its own after the line', (p) => C(p).phase === 'listen' && C(p).reply && C(p).reply !== words && !C(p).held, 30000);
      if (!a) { const c = C(await T.state()); console.log('  state:', JSON.stringify({ phase: c.phase, reply: c.reply, held: c.held, requestId: c.requestId, socket: c.socket, link: c.link, notice: c.notice, lost: c.lost, turns: c.turns, unavailable: c.unavailable })); }
      t.check('…his words, the line, the answer', a && C(a).turns === t0 + 3, a && { before: t0, after: C(a).turns });
    };
    await line(false, 'u-said', 'Looking now.');
    await line(true, 'u-shown', 'One moment.');
    await T.key('Escape');
    await T.until('Esc closes it', (p) => !C(p).open);
    await T.api.http('POST', '/api/voice/settings', { brain: 'api' });
  }

  // ─── Docked (C1, C2, C4, C20; redesign-8-3.md 3.3, 6.1): her column at the window's right edge after the drawer,
  // as the web's #shl-cru-dock; the choice and width this device's (crundi_cru_dock, crundi_cru_w in cru.json) ───
  {
    const prefs = () => { try { return JSON.parse(readFileSync(join(T.configDir, 'cru.json'), 'utf8')); } catch { return {}; } };
    await T.d.send({ cmd: 'resize', w: 1440, h: 900 });
    await t.sleep(800);
    if (dr(await T.state()).open) { await T.act('drawer', 'false'); await T.until('the drawer closed', (p) => !dr(p).open); }
    writeFileSync(join(T.configDir, 'cru.json'), JSON.stringify({ keyboard: false, voiceOff: false, chatView: false, crundi_cru_dock: '1' }));
    await T.act('cru');
    let p = await T.until('docking chosen: she opens as a column of 380', (p) => C(p).open && U(p).form === 'dock' && p.cruColumn === 380, 8000);
    t.check('C4: docked, the tab band\'s 40 is her header; always the chat, no field', p && U(p).headH === 40 && U(p).view === 'chat' && !U(p).field, p && U(p));
    t.check('…at the window\'s right edge, under the top bar', p && Math.abs(U(p).left + U(p).w - U(p).viewportW) < 1 && U(p).top === 44, p && { left: U(p).left, w: U(p).w, vw: U(p).viewportW, top: U(p).top });
    t.check('…no chat toggle in the bar; the header says "Float"', p && !(U(p).bar || []).includes('chat') && U(p).dockTitle === 'Float', p && { bar: U(p).bar, dock: U(p).dockTitle });
    await T.act('cru-menu-open', 'true');
    p = await T.until('…the menu', (p) => (U(p).menuItems || []).length > 0, 4000);
    t.check('…its menu has no "Chat view"', p && !U(p).menuItems.some((m) => /Chat view/.test(m)), p && U(p).menuItems);
    await T.act('cru-menu-open', 'false');
    await t.sleep(9000);
    t.check('C16: docked never closes by itself', C(await T.state()).open);
    {
      await t.sleep(1000);
      const m = T.frames.mark();
      await t.sleep(2500);
      t.check('…and an idle docked Cru draws nothing', T.frames.since(m).frames === 0, T.frames.since(m));
    }
    // The splitter: a drag (the column widens as it goes left), its keys once pressed, a double-click back to 380.
    const vw = U(p).viewportW, sx = vw - 380 - 3;
    await T.d.send({ cmd: 'mouse', kind: 'move', x: sx, y: 400 });
    await T.d.send({ cmd: 'mouse', kind: 'down', x: sx, y: 400 });
    await T.d.send({ cmd: 'mouse', kind: 'move', x: sx - 30, y: 400, buttons: ['left'] });
    await T.d.send({ cmd: 'mouse', kind: 'move', x: sx - 60, y: 400, buttons: ['left'] });
    await T.d.send({ cmd: 'mouse', kind: 'up', x: sx - 60, y: 400 });
    p = await T.until('C1: the splitter dragged 60 to the left: 440', (p) => p.cruColumn === 440, 4000);
    t.check('…and kept as the web keeps it', prefs().crundi_cru_w === '440', prefs());
    await T.key('Left');
    p = await T.until('…Left widens her by 16 (the splitter has the keys after the press)', (p) => p.cruColumn === 456, 3000);
    await T.key('Right'); await T.key('Right');
    p = await T.until('…Right narrows her by 16', (p) => p.cruColumn === 424, 3000);
    await T.key('Home');
    p = await T.until('…Home back to 380, and nothing stored', (p) => p.cruColumn === 380 && prefs().crundi_cru_w === undefined, 3000);
    for (let i = 0; i < 20; i++) await T.key('Left');
    p = await T.until('…never wider than 560', (p) => p.cruColumn === 560, 3000);
    await T.d.send({ cmd: 'mouse', kind: 'dblclick', x: vw - 560 - 3, y: 400 });
    p = await T.until('…a double-click back to 380', (p) => p.cruColumn === 380, 3000);
    // C20: Esc while docked gives the keys back; she stays.
    await T.act('cru-focus');
    await T.key('Escape');
    await t.sleep(400);
    t.check('C20: Esc while docked leaves her open', C(await T.state()).open && U(await T.state()).form === 'dock');
    // No room: she floats, the choice kept, and docks again when there is room (D3).
    // (840: 840 - 56 - 6 - 380 leaves the workbench 398, under 420; at 1000 she still docks, as the web's rule.)
    await T.d.send({ cmd: 'resize', w: 840, h: 700 });
    p = await T.until('too narrow: she floats, "Too narrow to dock"', (p) => U(p).form === 'float' && U(p).formWhy === 'narrow' && p.cruColumn == null, 5000);
    t.check('…the button says why', p && U(p).dockTitle === 'Too narrow to dock' && prefs().crundi_cru_dock === '1', p && { t: U(p).dockTitle, prefs: prefs() });
    await T.d.send({ cmd: 'resize', w: 1440, h: 900 });
    p = await T.until('…room again: docked again', (p) => U(p).form === 'dock' && p.cruColumn === 380, 5000);
    // The drawer under 1280: she floats beside the browser (D2).
    await T.d.send({ cmd: 'resize', w: 1200, h: 900 });
    await t.sleep(500);
    await T.act('drawer', 'true');
    p = await T.until('the drawer open at 1200: she floats, "beside the browser"', (p) => dr(p).open && U(p).form === 'float' && U(p).formWhy === 'browser', 8000);
    t.check('…"Too narrow to dock beside the browser"', p && U(p).dockTitle === 'Too narrow to dock beside the browser', p && U(p).dockTitle);
    await T.act('drawer', 'false');
    await T.d.send({ cmd: 'resize', w: 1440, h: 900 });
    p = await T.until('…closed, room again: docked', (p) => !dr(p).open && U(p).form === 'dock', 8000);
    // Float, from the header: kept.
    await T.act('cru-dock');
    p = await T.until('Float: she floats under the mark', (p) => U(p).form === 'float' && p.cruColumn == null, 4000);
    t.check('…and the choice is kept', prefs().crundi_cru_dock === '0', prefs());
    await T.act('cru-dock');
    p = await T.until('Dock as a side panel: docked again', (p) => U(p).form === 'dock' && p.cruColumn === 380, 4000);
    await T.act('cru');
    await T.until('the mark hides the column', (p) => !C(p).open && p.cruColumn == null, 4000);
    await T.act('cru-hover');
    await t.sleep(800);
    t.check('docked never opens by a hover', !C(await T.state()).open);
    writeFileSync(join(T.configDir, 'cru.json'), JSON.stringify({ keyboard: false, voiceOff: false, chatView: false }));
  }
  // The client's one microphone (voiceio::mic, round 10): while a chat's recorder or a widget has it, resting on the
  // mark does not open Cru (she would take it); given back, it does again.
  {
    // (Floating: the prefs above no longer dock her.)
    for (const who of ['chat', 'widget']) {
      await T.act('mic-take', who);
      await T.until(`${who === 'chat' ? 'a chat' : 'a widget'} has the microphone`, (p) => C(p).micHolder === who, 4000);
      await T.act('cru-hover');
      await t.sleep(800);
      t.check('…resting on the mark does not open Cru', !C(await T.state()).open);
    }
    await T.act('mic-take', '');
    await T.until('…given back: nobody has it', (p) => C(p).micHolder == null, 4000);
    await T.act('cru-hover');
    await T.until('…and resting on the mark opens her again', (p) => C(p).open, 4000);
    await T.act('cru');
    await T.until('closed', (p) => !C(p).open, 4000);
    // An idle client holds no audio output (voiceio::speaker opens it around a sound only).
    await T.until('…a few seconds on, no audio output is held open', (p) => C(p).speakersOpen === 0, 5000);
  }
  // Floating Cru over a dialog of the page's (the web's, 25 Dec): she opens over it and is used while it is open;
  // Esc in her closes her alone, and the keys go back to the dialog.
  {
    await T.ui('usage-open');
    await T.until('a dialog of the page\'s open (the usage history)', (p) => p.usageHistory?.open, 4000);
    await T.act('cru');
    await T.until('…Cru opens over it', (p) => C(p).open, 4000);
    await T.key('Escape');
    const p = await T.until('…Esc in her closes her alone', (p) => !C(p).open, 4000);
    t.check('…the dialog stays', !!p?.usageHistory?.open, p?.usageHistory);
    await T.key('Escape');
    await T.until('…the keys are the dialog\'s again: Esc closes it', (p) => !p.usageHistory?.open, 4000);
  }
}
