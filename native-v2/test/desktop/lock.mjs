// ─── The PC lock: the window locked behind the owner's PIN (F114) ───
// src/webapp-html.js applyPcLock (#pc-lock) and app/main.js pcLockAsk: the
// tray's "Lock (visible)" / "Lock (full)", Ctrl+Shift+L and Super+Shift+L,
// the PIN (the keypad or typed), a lock ended from the phone (the server's
// pc-lock event, no other action), and the auto lock after the PC's idle time.

import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export async function run(T, t) {
  const D = T.D;
  const L = (p) => D(p).lock;
  const menu = (p) => D(p).tray.menu;
  const item = (p, id) => menu(p).find((m) => m.id === id) || {};
  await T.api.http('POST', '/api/voice/kid/pin', { pin: '2468' });
  await T.ui('tab', 'inbox');
  let p = await T.state();
  t.check('the tray: "Lock (visible)" and "Lock (full)" after Open', JSON.stringify(menu(p).slice(4, 7).map((m) => m.label)) === JSON.stringify(['Open', 'Lock (visible)', 'Lock (full)'])
    && item(p, 'lock-visible').enabled && item(p, 'lock-full').enabled, menu(p));

  // The full lock, from the tray, a dialog left open first: the lock draws over it and leaves it
  // as it was (the web's lock, 8990 over .input-modal 210; F212, F218).
  await T.act('test-ask');
  await T.until('a dialog left open', (p) => !!p.dialog, 5000);
  await T.act('tray-pick', 'lock-full');
  p = await T.until('the tray\'s Lock (full): the opaque lock screen, the window locked', (p) => L(p).on && L(p).mode === 'full' && D(p).windowLocked, 15000);
  t.check('…the dialog left open stays, under the lock (not cancelled)', !!p.dialog && p.dialog.title === 'Left open', p.dialog);
  await t.sleep(400);
  // A press where the dialog's scrim is (which would dismiss it) lands on the lock instead.
  await T.mouse('click', 12, 200);
  await t.sleep(400);
  p = await T.state();
  t.check('…a press over the dialog\'s scrim is the lock\'s: the dialog is still open', !!p.dialog && L(p).on, p.dialog);
  // Its keys are the lock's (F228; the web drops every key outside the lock, WH:6533): Enter on
  // the lock answers no dialog under it, one left open or one opened while locked.
  await T.key('Enter');
  await t.sleep(400);
  p = await T.state();
  t.check('…Enter on the lock does not answer the dialog under it', !!p.dialog && L(p).on, p.dialog);
  await T.act('test-ask');
  await t.sleep(400);
  await T.key('Enter');
  await t.sleep(400);
  p = await T.state();
  t.check('…nor one opened while locked', !!p.dialog && p.dialog.title === 'Left open' && L(p).on, p.dialog);
  t.check('…the tray says "Locked"; the locks and Quit are off', item(p, 'kid').label === 'Locked' && !item(p, 'kid').enabled && !item(p, 'lock-visible').enabled && !item(p, 'lock-full').enabled && !item(p, 'quit').enabled, menu(p));
  await t.sleep(400);
  await T.snap('desktop', 'pc-lock-full');
  await still(T, t, 'the full lock');
  // …but the clock, once, as the minute turns.
  {
    await t.sleep(Math.max(0, 60000 - (Date.now() % 60000) - 2000));
    const s0 = await T.state();
    await t.sleep(4000);
    const s1 = await T.state(), n = (k) => (s1.renders?.[k] || 0) - (s0.renders?.[k] || 0);
    t.check('the minute turns: the lock is drawn once', n('pc-lock') === 1, { lock: n('pc-lock'), pad: n('pin-pad') });
  }
  await T.ui('window-close');
  await t.sleep(300);
  t.check('…the window\'s × keeps it', D(await T.state()).tray.hidden === false);
  for (const k of ['1', '1', '1', '1', 'OK']) await T.act('lock-key', k);
  p = await T.until('a wrong PIN on the keypad: "That is not the PIN", by its words', (p) => /not the PIN/.test(L(p).error) && L(p).tries >= 1 && !L(p).dead && L(p).on, 10000);
  await T.snap('desktop', 'pc-lock-wrong');
  // F248/F253: Tab and Tab Tab stay in the lock (the web drops keys outside #pc-lock, WH:6533):
  // the focus never reaches the title bar's Minimize or Maximize, and the PIN still goes in.
  await tabsKeepPin(T, t, L, 'the full lock');
  // F233: the PIN typed on the keyboard reaches the box (the web lets keys inside the lock
  // through, WH:6524): the right one and Enter unlock.
  await T.key('2468');
  await T.key('Enter');
  p = await T.until('the right PIN typed with real keys and Enter unlocks it, and the window is let go', (p) => !L(p).on && !D(p).windowLocked, 10000);
  t.check('…and the dialog is there as it was', !!p.dialog && p.dialog.title === 'Left open', p.dialog);
  await T.ui('dialog-answer', 'false');
  await T.until('…answered', (p) => !p.dialog, 5000);
  t.check('…the tray\'s items again', item(p, 'kid').label === 'Kid mode' && item(p, 'lock-full').enabled && item(p, 'quit').enabled, menu(p));

  // The visible lock, from Ctrl+Shift+L; ended from the phone (the server's event alone).
  await T.key('l', ['ctrl', 'shift']);
  p = await T.until('Ctrl+Shift+L: the visible lock', (p) => L(p).on && L(p).mode === 'visible', 15000);
  await t.sleep(400);
  await T.snap('desktop', 'pc-lock-visible');
  // The strip alone: the app stands behind it, and a press on it or a key does nothing there.
  p = await T.state();
  const tab = p.tab;
  const other = await T.ui('find', 'Kanban');
  if (other?.ok) await T.mouse('click', other.x + other.w / 2, other.y + other.h / 2);
  await T.key('k', ['ctrl']);
  await t.sleep(400);
  p = await T.state();
  t.check('…a press on a tab and Ctrl+K do nothing under it, and the PIN box has the keys', L(p).on && p.tab === tab && !p.jump?.open && L(p).pinFocused === true, { tab: p.tab, lock: L(p), jump: p.jump?.open });
  await T.api.http('POST', '/api/lock/end', {});
  await T.until('ended from the phone: unlocked with no other action', (p) => !L(p).on && !D(p).windowLocked, 10000);
  // The windowed lock has no keypad: the keyboard is the way in at the PC (F233).
  await T.key('l', ['ctrl', 'shift']);
  await T.until('the visible lock again', (p) => L(p).on && L(p).mode === 'visible', 15000);
  await t.sleep(400);
  await tabsKeepPin(T, t, L, 'the visible lock');
  await T.key('2468');
  await T.key('Enter');
  await T.until('…the PIN typed with real keys and Enter unlocks the visible lock', (p) => !L(p).on && !D(p).windowLocked, 10000);
  await T.key('l', ['super', 'shift']);
  await T.until('Super+Shift+L: the full lock', (p) => L(p).on && L(p).mode === 'full', 15000);
  await T.api.http('POST', '/api/lock/end', {});
  await T.until('…ended', (p) => !L(p).on, 10000);

  for (const mode of ['full', 'visible']) {
    // Cru's screen with the lock on: her keys, and the PIN box after it.
    await T.act('tray-pick', `lock-${mode}`);
    await T.until(`${mode}: locked, Cru to open`, (p) => L(p).on && L(p).mode === mode, 15000);
    await T.act('cru');
    await T.until('…Cru opens', (p) => D(p).cru.open && D(p).cru.ui?.w > 0, 8000);
    await t.sleep(600);
    await T.key('k', ['ctrl']);
    await t.sleep(300);
    p = await T.state();
    t.check('…Ctrl+K leaves the screen as it is', !p.jump?.open && L(p).on, p.jump);
    if (p.jump?.open) await T.key('k', ['ctrl']);
    for (const k of ['Tab', 'Tab', 'Enter']) await T.key(k);
    await t.sleep(400);
    p = await T.state();
    t.check('…so do Tab and Enter', D(p).cru.open && L(p).on && p.tab === 'inbox' && !p.dialog && !p.shellMenu, { cru: D(p).cru.open, tab: p.tab, dialog: p.dialog });
    if (!D(p).cru.open) await T.act('cru');
    await T.act('cru-keyboard', 'true');
    await T.until('…typing to her', (p) => D(p).cru.keyboard, 5000);
    await t.sleep(300);
    await T.key('hello');
    await T.until('…goes into her box', (p) => D(p).cru.ui?.typed === 'hello', 5000);
    await T.key('a', ['ctrl']);
    await T.key('Backspace');
    await T.until('…and Ctrl+A with Backspace empties it', (p) => D(p).cru.ui?.typed === '', 5000);
    await T.act('cru-keyboard', 'false');
    await T.act('cru');
    await T.until('…closed, the PIN box has the keys', (p) => !D(p).cru.open && L(p).pinFocused === true, 8000);
    await T.api.http('POST', '/api/lock/end', {});
    await T.until('…ended', (p) => !L(p).on, 10000);
    // A menu closes when the lock comes.
    await T.ui('switcher');
    await T.until(`${mode}: a menu`, (p) => !!p.shellMenu, 5000);
    await T.act('tray-pick', `lock-${mode}`);
    await T.until('…closes', (p) => L(p).on && L(p).mode === mode && !p.shellMenu, 5000);
    p = await T.state();
    t.check('…and the PIN box has the keys', L(p).pinFocused === true, L(p));
    await T.api.http('POST', '/api/lock/end', {});
    await T.until('…ended', (p) => !L(p).on, 10000);
    if ((await T.state()).shellMenu) await T.key('Escape');
  }

  // A file window with an edit not saved, under the lock and under kid mode: Ctrl+S, Ctrl+F and Ctrl+K
  // stay Cru's screen's; unlocked, Ctrl+S saves it again.
  {
    const file = join(T.projDir, 'held.txt'), Wn = (p) => p.workspace?.wins || [];
    writeFileSync(file, 'as it was\n');
    await T.ui('tab', 'files');
    await T.ui('workspace:files-open', file);
    let s = await T.until('a file in a window, its edit not saved', (p) => (p.workspace?.files?.tabs || []).some((x) => x.title === file), 10000);
    const id = (s?.workspace?.files?.tabs || []).find((x) => x.title === file)?.id;
    await T.ui('workspace:win-undock', String(id));
    await T.until('…undocked', (p) => Wn(p).some((x) => x.id === id), 5000);
    await T.ui('workspace:win-edit', String(id), 'typed, not saved\n');
    await T.until('…edited', (p) => Wn(p).find((x) => x.id === id)?.dirty, 5000);
    const win = (p) => Wn(p).find((x) => x.id === id) || {};
    for (const how of ['lock', 'kid']) {
      if (how === 'lock') { await T.act('tray-pick', 'lock-full'); await T.until('locked', (p) => L(p).on, 15000); await T.act('cru'); }
      else await T.act('kid-start', 'tray');
      await T.until(`${how}: Cru's screen open`, (p) => D(p).cru.open && D(p).cru.ui?.w > 0, 15000);
      await t.sleep(600);
      for (const k of ['s', 'f', 'k']) { await T.key(k, ['ctrl']); await t.sleep(300); }
      p = await T.state();
      t.check(`…${how}: Ctrl+S, Ctrl+F and Ctrl+K leave the window and the screen as they were`,
        readFileSync(file, 'utf8').replace(/\r\n/g, '\n') === 'as it was\n' && win(p).dirty && !win(p).find && !p.jump?.open && D(p).cru.open, { win: win(p), jump: p.jump?.open });
      if (how === 'lock') { await T.act('cru'); await T.api.http('POST', '/api/lock/end', {}); await T.until('…ended', (p) => !L(p).on && !D(p).cru.open, 10000); }
      else { await T.api.http('POST', '/api/voice/kid/end', {}); await T.act('kid-state', JSON.stringify({ on: false })); await T.until('…ended', (p) => !D(p).kid.on && !D(p).cru.open, 10000); }
      await t.sleep(300);
    }
    await T.key('s', ['ctrl']);
    await T.until('unlocked, Ctrl+S saves the window again', (p) => !win(p).dirty && readFileSync(file, 'utf8').replace(/\r\n/g, '\n') === 'typed, not saved\n', 8000);
    await T.ui('workspace:win-close', String(id));
    await T.until('…closed', (p) => !Wn(p).some((x) => x.id === id), 5000);
    rmSync(file, { force: true });
    await T.ui('tab', 'inbox');
  }

  // Cru's page asks for a file and for a new window: the system's dialog (the driver's pick) and the system's browser
  // as a page's own; while the PC is locked or in kid mode, neither.
  {
    const CS = (p) => D(p).cruScreen;
    const picked = join(T.projDir, 'held-pick.txt');
    writeFileSync(picked, 'invented\n');
    const doc = `<!doctype html><title>HOW</title><body style="margin:0"><input id="f" type="file" style="display:block;width:100vw;height:60px;margin:0"><a id="o" href="https://example.invalid/HOW" target="_blank" style="display:block;width:100vw;height:60px">open</a><script>f.onchange=function(){document.title='picked '+(f.files[0]?f.files[0].name:'none')}</script></body>`;
    const page = async (what) => {
      // (After the screen the server has, which Cru asks for as she opens.)
      await t.sleep(1200);
      await T.act('cru-event', JSON.stringify({ type: 'screen', screen: { title: 'Files', doc: doc.replaceAll('HOW', what) } }));
      const got = await T.until(`${what}: the page in Cru's frame`, (p) => CS(p).frame && CS(p).painted && CS(p).title === what, 30000);
      if (!got) { const q = await T.state(); console.log(`(${what}: Cru's screen ${JSON.stringify({ ...CS(q), screen: !!CS(q).screen, open: D(q).cru.open })})`); }
      return got;
    };
    const press = async (y) => T.act('cru-frame-press', 20, y);
    await T.act('cru');
    await T.until('Cru open', (p) => D(p).cru.open, 8000);
    await page('open');
    await T.ui('workspace:pick-next', picked);
    await press(30);
    await T.until('…its file input: the system\'s dialog, the file in the page', (p) => CS(p).title === 'picked held-pick.txt', 10000);
    await press(90);
    await T.until('…its link to a new window: the system\'s browser', (p) => CS(p).opened === 'https://example.invalid/open', 10000);
    await T.act('cru');
    for (const how of ['lock', 'kid']) {
      if (how === 'lock') { await T.act('tray-pick', 'lock-full'); await T.until('locked', (p) => L(p).on, 15000); await T.act('cru'); }
      else await T.act('kid-start', 'tray');
      await T.until(`${how}: Cru's screen`, (p) => D(p).cru.open, 15000);
      await page(how);
      await T.ui('workspace:pick-next', picked);
      await press(30);
      await press(90);
      await t.sleep(1500);
      p = await T.state();
      t.check(`…${how}: no file dialog and no new window from her page`, CS(p).title === how && CS(p).opened !== `https://example.invalid/${how}`, { title: CS(p).title, opened: CS(p).opened });
      if (how === 'lock') { await T.act('cru'); await T.api.http('POST', '/api/lock/end', {}); await T.until('…ended', (p) => !L(p).on && !D(p).cru.open, 10000); }
      else { await T.api.http('POST', '/api/voice/kid/end', {}); await T.act('kid-state', JSON.stringify({ on: false })); await T.until('…ended', (p) => !D(p).kid.on && !D(p).cru.open, 10000); }
    }
    // Unlocked again: the dialog as before (it takes the pick left from above).
    await T.act('cru');
    await page('again');
    await press(30);
    await T.until('unlocked: her page\'s file dialog again', (p) => CS(p).title === 'picked held-pick.txt', 10000);
    await T.act('cru-screen-close');
    await T.act('cru');
    await T.until('…Cru closed', (p) => !D(p).cru.open, 8000);
    rmSync(picked, { force: true });
  }

  // Auto lock: the setting comes with the server's event; the PC's idle time (as the OS would say it).
  await T.api.http('POST', '/api/lock/auto', { on: true, minutes: 1, mode: 'visible' });
  await T.until('auto lock on: the idle watch runs', (p) => L(p).auto.on && L(p).auto.minutes === 1 && L(p).idleWatch, 10000);
  await T.act('lock-idle', '30');
  await t.sleep(800);
  t.check('…30 s idle: not yet', !L(await T.state()).on);
  await T.act('lock-idle', '61');
  await T.until('…a minute idle: locked, in the setting\'s mode', (p) => L(p).on && L(p).mode === 'visible', 10000);
  await T.api.http('POST', '/api/lock/end', {});
  await T.until('…ended', (p) => !L(p).on, 10000);
  await T.act('lock-idle', '90');
  await t.sleep(800);
  t.check('…once per idle stretch', !L(await T.state()).on);
  await T.act('lock-idle', '1');
  await T.act('lock-idle', '0', 'true');
  await T.until('…the OS\'s screen locked: locked', (p) => L(p).on, 10000);
  await T.api.http('POST', '/api/lock/end', {});
  await T.api.http('POST', '/api/lock/auto', { on: false });
  await T.act('lock-idle', '');
  await T.until('auto lock off: the watch stops', (p) => !L(p).on && !L(p).auto.on, 10000);
  await T.ui('tab', 'workbench');
}

// Locked and left alone: 3 s with nothing of the lock drawn and no frame asked for. The clock's
// minute is the one thing it draws: the 3 s are taken inside one.
async function still(T, t, which) {
  const left = 60000 - (Date.now() % 60000);
  if (left < 5000) await t.sleep(left + 700);
  await t.sleep(800);
  const m = T.frames.mark(); const s0 = await T.state();
  await t.sleep(3000);
  const f = T.frames.since(m); const s1 = await T.state();
  const r = Object.fromEntries(Object.entries(s1.renders || {}).filter(([k, v]) => v !== (s0.renders?.[k] ?? 0)).map(([k, v]) => [k, v - (s0.renders?.[k] ?? 0)]));
  t.check(`${which}: nothing is drawn for 3 s`, f.frames === 0 && !r['pc-lock'] && !r['pin-pad'], { f, r });
}

// Tab, then Tab Tab, then Shift+Tab: the PIN box keeps the keys each time (Minimize and Maximize,
// the title bar's tab stops, never get them), and the keys typed after a Tab still reach it.
async function tabsKeepPin(T, t, L, which) {
  const pin = async () => L(await T.state()).pinFocused === true;
  t.check(`${which}: the PIN box has the keys`, await pin(), L(await T.state()));
  await T.key('Tab');
  await t.sleep(250);
  t.check(`…after Tab the PIN box still has them (not Minimize)`, await pin(), L(await T.state()));
  await T.key('Tab');
  await T.key('Tab');
  await t.sleep(250);
  t.check(`…after Tab Tab too (not Maximize)`, await pin(), L(await T.state()));
  await T.key('Tab', ['shift']);
  await t.sleep(250);
  t.check(`…and after Shift+Tab`, await pin(), L(await T.state()));
  await T.key('Tab');
}
