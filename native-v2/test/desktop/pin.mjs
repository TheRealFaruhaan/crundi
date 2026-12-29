// ─── Settings, PIN and PC lock: the one PIN, both locks, the auto lock ───
// docs/build/redesign-8-4b.md 16.5 (the web's crundi-settings-cru.js, "PIN
// and PC lock"). Before lock.mjs: it starts with no PIN. The lock's own
// screen is lock.mjs's; here is what the page asks for and what pclock and
// idle.rs take of it, the clock given by the driver (lock-idle).

export async function run(T, t) {
  const D = T.D;
  const L = (p) => D(p).lock;
  const P = (p) => p.areas.ops.settings.pages?.pin || {};
  const set = (n, ...a) => T.ui('ops:settings-do', n, ...a.map(String));
  const form = async (...a) => { const r = await set('form', ...a); await t.sleep(120); return r; };
  const send = async (pin) => { await form('pin', pin); await form('ok'); };
  const still = async (name) => {
    await T.ui('toasts-clear');
    await t.sleep(1500);
    const mine = (s) => Object.fromEntries(Object.entries(s.renders || {}).filter(([k]) => /^settings|^pc-lock|^pin-pad/.test(k)));
    const a = mine(await T.state());
    await t.sleep(3000);
    const b = mine(await T.state());
    const more = Object.keys(b).filter((k) => b[k] !== (a[k] ?? 0));
    t.check(`pin: ${name}: still for 3 s, nothing of it is drawn`, more.length === 0, more);
  };

  // The parts before it (passwords, tray) set a PIN for their own checks: this one starts with none.
  await T.api.http('POST', '/api/voice/kid/pin', { remove: true });
  await T.ui('tab', 'settings');
  await T.ui('ops:settings-open', 'pin');
  let p = await T.until('pin: the page opens alone, with no PIN', (p) => P(p).set === false && P(p).lock === 'Set a PIN first');
  if (!p) return;
  t.check('pin: nothing locks without one, and the auto lock is off', P(p).auto.off === true && P(p).auto.on === false, P(p));
  await set('lock', 'full');
  await set('auto', 'true');
  await t.sleep(500);
  p = await T.state();
  t.check('pin: …also when asked for', !L(p).on && !P(p).auto.on, P(p));

  // ─── Set: 4 to 8 digits, said under the field, the form stays ───
  await set('pin');
  p = await T.until('pin: Set asks for one', (p) => P(p).form?.title === 'Set a PIN' && P(p).form.ok === 'Set');
  await send('123');
  p = await T.until('pin: three digits: "4 to 8 digits" under the field', (p) => P(p).form?.errors?.pin === '4 to 8 digits');
  t.check('pin: what is typed is never told', p && P(p).form.fields.pin === true && !JSON.stringify(p).includes('"123"'), p && P(p).form);
  await send('12a45678');
  p = await T.state();
  t.check('pin: a letter does not go in', !P(p).form || P(p).form.errors.pin === '4 to 8 digits' || P(p).set, P(p).form);
  if (P(await T.state()).form) await send('1357');
  p = await T.until('pin: set, and the form is gone', (p) => P(p).set && !P(p).form && P(p).lock === 'Unlocked');
  await T.until('pin: the server has it', (p) => p.areas.ops.settings.pages.pin.set, 3000);
  t.check('pin: the server says so too', (await T.api.http('GET', '/api/lock')).body?.pinSet === true);
  await still('with a PIN');
  await T.snap('desktop', 'settings-pin');

  // ─── Changed ───
  await set('pin');
  await T.until('pin: Change asks for a new one', (p) => P(p).form?.title === 'Change the PIN' && P(p).form.ok === 'Change');
  await send('24680');
  await T.until('pin: changed', (p) => P(p).set && !P(p).form);

  // ─── Lock now, both ways, and Unlock from here ───
  await set('lock', 'visible');
  p = await T.until('pin: Lock now, screen visible', (p) => L(p).on && L(p).mode === 'visible' && /^Locked since .+, screen visible$/.test(P(p).lock || ''));
  if (p) t.check('pin: pclock knows since when and by what', L(p).by === 'settings' && Math.abs(Date.now() - L(p).since) < 60000 && L(p).pinSet === true, L(p));
  await T.snap('desktop', 'settings-pin-locked');
  await set('unlock');
  await T.until('pin: Unlock', (p) => !L(p).on && P(p).lock === 'Unlocked' && !D(p).windowLocked);
  await set('lock', 'full');
  p = await T.until('pin: Lock now, full', (p) => L(p).on && L(p).mode === 'full' && /^Locked since [^,]+$/.test(P(p).lock || ''));
  // ─── The eye (the web's secret field, kind 'secret'): Show draws the digits; hidden again when the PIN goes ───
  const eye = async (name) => { for (let i = 0; i < 20; i++) { const f = await T.ui('find', name); if (f?.ok) return f; await t.sleep(100); } return null; };
  const click = (f) => T.mouse('click', f.x + f.w / 2, f.y + f.h / 2);
  // (Invented digits; none of them in the state, the log or a name while hidden.)
  for (const k of ['9', '7', '5', '3']) await T.act('lock-key', k);
  let e = await eye('Show');
  t.check('pin: the lock\'s box has the eye at its end, "Show"', !!e, e);
  p = await T.state();
  t.check('pin: …hidden, nothing of the digits in the state', L(p).pinLen === 4 && !JSON.stringify(p).includes('9753'), L(p));
  if (e) {
    await click(e);
    const h = await eye('Hide');
    // (find matches any label holding the words, and the page under the lock has others with "Show": none at the eye.)
    const at = (f, g) => !!f?.ok && !!g?.ok && Math.abs(f.x - g.x) < 2 && Math.abs(f.y - g.y) < 2;
    t.check('pin: a press on it shows them: "Hide" in its place', at(h, e) && !at(await T.ui('find', 'Show'), e), h);
    p = await T.state();
    t.check('pin: …the keys still the pad\'s, the digits still 4', L(p).pinFocused === true && L(p).pinLen === 4, L(p));
    await T.snap('desktop', 'lock-pin-shown');
    // Sent and refused: hidden again.
    await T.act('lock-key', 'OK');
    await T.until('pin: that PIN is refused', (p) => /not the PIN/.test(L(p).error) && L(p).on);
    t.check('pin: …and the box is hidden again ("Show")', at(await eye('Show'), e) && !at(await T.ui('find', 'Hide'), e));
    // Shown, then the lock goes and comes back: hidden.
    await T.act('lock-key', '1');
    await click(await eye('Show'));
    await eye('Hide');
    await set('unlock');
    await T.until('pin: unlocked', (p) => !L(p).on);
    await set('lock', 'visible');
    await T.until('pin: locked again, screen visible', (p) => L(p).on && L(p).mode === 'visible');
    const v = await eye('Show');
    t.check('pin: the strip\'s box has the eye too, hidden again', !!v && !(await T.ui('find', 'Hide'))?.ok, v);
    await T.snap('desktop', 'lock-strip-eye');
    await set('unlock');
    await T.until('pin: unlocked', (p) => !L(p).on);
    await set('lock', 'full');
    await T.until('pin: Lock now, full, again', (p) => L(p).on && L(p).mode === 'full');
  }
  // The old PIN no longer opens it; the new one does.
  for (const k of ['1', '3', '5', '7', 'OK']) await T.act('lock-key', k);
  await T.until('pin: the old PIN is refused', (p) => /not the PIN/.test(L(p).error) && L(p).on);
  // Five wrong tries lock it: the server's words.
  for (let i = 0; i < 5 && !/Too many tries/.test(L(await T.state()).error || ''); i++) {
    const was = L(await T.state()).tries;
    for (const k of ['1', '1', '1', '1', 'OK']) await T.act('lock-key', k);
    for (let j = 0; j < 40 && L(await T.state()).tries === was; j++) await t.sleep(100);
  }
  p = await T.state();
  t.check('pin: after five wrong tries: "Too many tries…"', /^Too many tries\. Try again in \d+ seconds?/.test(L(p).error), L(p).error);
  // The pad is dead until then, by its keys and by the keyboard, and counts nothing off on the screen.
  t.check('pin: …the pad is dead', L(p).dead === true && L(p).pinLen === 0, L(p));
  const tries = L(p).tries;
  for (const k of ['2', '4', '6']) await T.act('lock-key', k);
  await T.key('80');
  await T.key('Enter');
  await t.sleep(400);
  p = await T.state();
  t.check('pin: …no key goes in, and nothing is asked of the server', L(p).pinLen === 0 && L(p).tries === tries && L(p).on, L(p));
  await still('the lock, its pad dead');
  await T.api.http('POST', '/api/lock/end', {});
  await T.until('pin: ended from the phone, the page hears of it', (p) => !L(p).on && P(p).lock === 'Unlocked');

  // ─── Auto lock: each saved at once, taken by idle.rs ───
  await set('auto', 'true');
  await T.until('pin: auto lock on, and the PC watches', (p) => P(p).auto.on && L(p).auto.on && L(p).idleWatch);
  await set('after', '2');
  await set('as', 'visible');
  p = await T.until('pin: after 2 min, screen visible', (p) => P(p).auto.minutes === '2' && P(p).auto.mode === 'visible' && L(p).auto.minutes === 2 && L(p).auto.mode === 'visible');
  const kept = (await T.api.http('GET', '/api/lock')).body;
  t.check('pin: the server keeps it', kept?.auto?.on === true && kept.auto.minutes === 2 && kept.auto.mode === 'visible', kept?.auto);
  await T.act('lock-idle', '110');
  await t.sleep(700);
  t.check('pin: 110 s without a key: not yet', !L(await T.state()).on);
  await T.act('lock-idle', '121');
  p = await T.until('pin: two minutes: locked as it says, by the auto lock', (p) => L(p).on && L(p).mode === 'visible' && L(p).by === 'auto');
  await set('unlock');
  await T.until('pin: unlocked', (p) => !L(p).on);
  await T.act('lock-idle', '1');
  await set('auto', 'false');
  await T.until('pin: auto lock off again', (p) => !P(p).auto.on && !L(p).auto.on);
  await T.act('lock-idle', '');

  // ─── While kid mode runs the PIN stays as it is ───
  // (From a browser's own Settings: its kid screen is that browser's. A start that says nothing of where it comes
  // from goes to the PC client used last, this one, since next-2.md D.)
  await fetch(T.SERVER + '/api/voice/kid/start', { method: 'POST', body: JSON.stringify({ minutes: 5 }),
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + T.session.token, 'x-crundi-client': 'web/1.21.11' } });
  const on = await T.until('pin: kid mode runs: the page says so', (p) => P(p).kid === true && !D(p).kid.on, 8000);
  if (on) {
    await set('pin');
    await t.sleep(300);
    t.check('pin: …and Change opens nothing', !P(await T.state()).form);
    t.check('pin: …as the server would refuse it (423)', (await T.api.http('POST', '/api/voice/kid/pin', { pin: '1111' })).status === 423);
  }
  await T.api.http('POST', '/api/voice/kid/end', {});
  await T.until('pin: ended', (p) => P(p).kid === false && !D(p).kid.on);
  await T.ui('tab', 'workbench');
}
