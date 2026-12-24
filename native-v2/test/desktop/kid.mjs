// ─── Kid mode: started from the tray, left only with the PIN ───
// Ported from native-gpui/test/desktop.mjs ("Kid mode…"), with v2's check:
// the PIN pad's keys re-render the pad alone,
// and at rest, with the pad open and on a break it draws nothing.

import { join } from 'node:path';

const delta = (r0, r1) => Object.fromEntries(Object.keys(r1 || {}).map((k) => [k, (r1[k] || 0) - ((r0 || {})[k] || 0)]).filter(([, v]) => v));

export async function run(T, t) {
  const D = T.D;
  const K = (p) => D(p).kid;
  await T.api.http('POST', '/api/voice/kid/pin', { pin: '2468' });
  // On the Inbox (the workbench's empty launcher pane animates by design).
  await T.ui('tab', 'inbox');
  // A dialog left open (as Cru's open:true card move leaves one): the kid screen covers it (F212)
  // and leaves it as it was, as the web's (F231); its keys are the kid screen's (F228).
  await T.act('test-ask');
  await T.until('a dialog left open', (p) => !!p.dialog, 5000);
  await T.act('kid-start', 'tray');
  const k0 = await T.until('the kid screen opens over everything', (p) => K(p).on && D(p).cru.open, 15000);
  t.check('…the dialog left open stays, under it (not cancelled)', !!k0.dialog && k0.dialog.title === 'Left open', k0.dialog);
  await T.key('Enter');
  await t.sleep(400);
  t.check('…Enter does not answer it', !!(await T.state()).dialog);
  await t.sleep(500);
  await T.snap('desktop', 'cru-kid');
  // Its keyboard button (F194): typing; back to the voice needs a Deepgram key, which this
  // server has not: it says so and stays in keyboard mode (keyboard(false), VJ:949).
  await T.act('kid-keyboard', 'true');
  await T.until('the kid keyboard button: typing to Cru', (p) => D(p).cru.keyboard);
  await T.act('kid-keyboard', 'false');
  await T.until('…back to the voice with no Deepgram key: it says so', (p) => /Deepgram key: add one in Settings, Voice assistant/.test(D(p).cru.notice || ''));
  t.check('…and stays in keyboard mode', D(await T.state()).cru.keyboard);
  await T.key('Escape');
  await t.sleep(300);
  t.check('Esc does not leave it', K(await T.state()).on);
  await still('the kid screen at rest');
  await T.act('kid-pin');
  await T.until('the PIN pad', (p) => K(p).pin);
  await still('the PIN pad open');
  const s0 = await T.state();
  for (const k of ['1', '1', '1', '1']) await T.act('kid-key', k);
  await T.until('…four digits', (p) => K(p).pinLen === 4);
  await t.sleep(500);
  {
    const r = delta(s0.renders, (await T.state()).renders);
    t.check('v2: the PIN\'s keys re-render the pad only', r['pin-pad'] >= 1 && Object.keys(r).every((k) => ['pin-pad', 'kid-screen', 'cru', 'inbox'].includes(k)), r);
  }
  await T.act('kid-key', 'OK');
  await T.until('a wrong PIN: "That is not the PIN"', (p) => /not the PIN/.test(K(p).pinError) && K(p).on, 10000);
  await T.snap('desktop', 'cru-kid-pin');
  for (const k of ['2', '4', '6', '8', 'OK']) await T.act('kid-key', k);
  {
    const p = await T.until('the right PIN leaves kid mode', (p) => !K(p).on && !D(p).cru.open, 10000);
    t.check('…and the dialog is there as it was', !!p.dialog && p.dialog.title === 'Left open', p.dialog);
    await T.ui('dialog-answer', 'false');
    await T.until('…answered', (p) => !p.dialog, 5000);
  }
  // F236: kid mode from the Inbox opened by a real click on its button, left with a real pointer
  // on the pad: the Inbox button looks as it did before (no focus ring left on it).
  await T.ui('tab', 'workbench');
  await t.sleep(300);
  // (Where the rail has it: its place moves with the window and what the parts before left.)
  const ib = await T.ui('find', 'Inbox');
  t.check('the Inbox button is on screen', !!ib?.ok, ib);
  if (ib?.ok) await T.mouse('click', ib.x + ib.w / 2, ib.y + ib.h / 2);
  await T.until('the Inbox, from its button', (p) => p.tab === 'inbox', 3000);
  await T.mouse('move', 700, 500);
  await t.sleep(400);
  const before = join(T.OUT, 'kid-inbox-before.png'), after = join(T.OUT, 'kid-inbox-after.png');
  await T.d.send({ cmd: 'snapshot', path: before });
  await T.act('kid-start', 'tray');
  await T.until('kid mode again', (p) => K(p).on && D(p).cru.open, 15000);
  await T.act('kid-pin');
  await T.until('the PIN pad', (p) => K(p).pin);
  await t.sleep(500);
  for (const k of ['2', '4', '6', '8', 'OK']) {
    const b = await T.ui('find', k);
    if (!b?.ok) t.check(`the pad's key ${k} is on screen`, false, b);
    else await T.mouse('click', b.x + b.w / 2, b.y + b.h / 2);
    await t.sleep(120);
  }
  await T.until('…left with the pad, clicked', (p) => !K(p).on && !D(p).cru.open, 10000);
  await T.mouse('move', 700, 500);
  await t.sleep(700);
  await T.d.send({ cmd: 'snapshot', path: after });
  const n = T.diff(before, after, '240x100+0+760');
  t.check('…the Inbox button looks as before kid mode (no ring left on it)', n === 0, n);

  // The break: her face and "See you soon", still, and no key goes anywhere but the grown-ups' pad.
  await T.act('kid-start', 'tray');
  await T.until('kid mode for the break', (p) => K(p).on && D(p).cru.open, 15000);
  await T.act('kid-state', JSON.stringify({ on: true, paused: true }));
  await T.until('the break', (p) => K(p).paused);
  await still('the break');
  await T.snap('desktop', 'cru-kid-break');
  await T.key('hello');
  await T.key('Enter');
  await T.key('k', ['ctrl']);
  await T.key('Escape');
  await t.sleep(400);
  {
    const p = await T.state();
    t.check('…keys do nothing on a break', K(p).on && K(p).paused && !p.jump?.open && !p.dialog && D(p).cru.phase !== 'think', { kid: K(p), jump: p.jump?.open });
  }
  // The pad by the keyboard alone, too many tries, and the pad dead while the time runs.
  await T.act('kid-pin');
  await T.until('…the grown-ups\' pad opens over it', (p) => K(p).pin);
  await T.key('Tab');
  await T.key('135');
  await T.until('…its digits typed without a click, Tab staying inside', (p) => K(p).pinLen === 3);
  await T.key('Backspace');
  await T.until('…Backspace takes the last', (p) => K(p).pinLen === 2);
  await T.key('123456789');
  await T.until('…never more than eight', (p) => K(p).pinLen === 8);
  for (let i = 0; i < 8 && !K(await T.state()).pinDead; i++) {
    if (!K(await T.state()).pinLen) await T.key('1111');
    await T.key('Enter');
    await T.until('…a try answered', (p) => K(p).pinLen === 0, 5000);
    await t.sleep(300);
  }
  {
    const p = await T.until('…too many tries: until when, and the pad dead', (p) => K(p).pinDead && /^Too many tries\. Try again in \d+ seconds?/.test(K(p).pinError), 5000);
    await T.key('2468');
    await T.key('Enter');
    await t.sleep(400);
    t.check('…the right PIN does not go in either', p && K(await T.state()).on && K(await T.state()).pinLen === 0, K(await T.state()));
    await T.snap('desktop', 'cru-kid-tries');
    await still('the pad dead');
  }
  await T.api.http('POST', '/api/voice/kid/end', {});
  await T.act('kid-state', JSON.stringify({ on: false }));
  await T.until('kid mode ended from another client', (p) => !K(p).on && !D(p).cru.open, 10000);
  await T.api.http('POST', '/api/voice/kid/pin', { pin: '2468' });
  await T.ui('tab', 'workbench');

  // Nothing of it drawn and no frame asked for in 3 s. Two things that are not the kid screen's draw now and
  // then: Cru asks for the services every 15 s and is drawn with the answer (cru.rs, SERVICES_EVERY), so the 3 s
  // are taken between two of those; and the Inbox under it hears of what is new, so 3 s where it alone was drawn
  // are taken again, once.
  async function still(what) {
    await T.ui('toasts-clear');
    for (let again = true; ; again = false) {
      await t.sleep(600);
      await T.settle(1000, 5000);
      const due = D(await T.state()).due?.cru;
      if (due != null && due < 4000) await t.sleep(due + 1500);
      const m = T.frames.mark(); const s0 = await T.state();
      await t.sleep(3000);
      const f = T.frames.since(m), r = delta(s0.renders, (await T.state()).renders);
      if (again && f.frames && Object.keys(r).length && Object.keys(r).every((k) => k.startsWith('inbox'))) continue;
      t.check(`${what}: nothing is drawn for 3 s`, f.frames === 0, { f, r });
      return;
    }
  }
}
