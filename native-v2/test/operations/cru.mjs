// operations.mjs's "cru" section: run(T, t) with T from t.begin('ops') (test/lib.mjs).
// Settings, Voice assistant and Kid mode (docs/build/redesign-8-4b.md 16.4,
// docs/build/redesign-8-cloud.md job AJ), against the test server: each row
// saved at once, one refused with its reason under it, the limits (H9: blank
// is no limit, a bad value is an error and is not sent), the keys that leave
// the limits alone, what wakes Cru, the notebook; leaving with a change; still
// for 3 s. The microphone, its trainings and the sound of a voice are
// electron/voice.mjs's and desktop/wake.mjs's.

export async function run(T, t) {
  const api = T.api.http;
  const pages = (p) => p.areas.ops.settings.pages || {};
  const V = (p) => pages(p).voice || {};
  const set = (n, ...a) => T.act('settings-do', n, ...a);
  const field = (n, v) => T.act('settings-field', n, v);
  const saved = async () => (await api('GET', '/api/voice/settings')).body;
  const still = async (name, page) => {
    await T.ui('toasts-clear');
    await t.sleep(1500);
    const mine = (s) => Object.fromEntries(Object.entries(s.renders || {}).filter(([k]) => /^settings|^voice-device/.test(k)));
    const a = mine(await T.state());
    await t.sleep(3000);
    const b = mine(await T.state());
    const more = Object.keys(b).filter((k) => b[k] !== (a[k] ?? 0));
    t.check(`cru: ${name}: still for 3 s, nothing of it is drawn`, more.length === 0, more);
  };

  await T.ui('tab', 'settings');
  await T.act('settings-open', 'voice');
  let p = await T.until('cru: the page opens alone and is read', (p) => V(p).hold?.read === 'ready' && !!V(p).model);
  if (!p) return;
  const was = await saved();
  t.check('cru: what the server has is on it', V(p).model === was.model && V(p).brain === was.brain && V(p).volume === String(was.volume), V(p));
  await still('Cru\'s page');
  await T.snap('settings-voice');

  // ─── Rows that save at once ───
  await set('volume', '70');
  await set('pauseMs', '3000');
  await set('speechRate', '1.15');
  await T.until('cru: three choices at once, all kept', (p) => V(p).volume === '70' && V(p).pauseMs === '3000' && V(p).speechRate === '1.15' && V(p).hold.busy.length === 0);
  let now = await saved();
  t.check('cru: the server keeps them', now.volume === 70 && now.pauseMs === 3000 && now.speechRate === 1.15, now);
  await set('away', 'true');
  p = await T.until('cru: on its own', (p) => V(p).away === true && V(p).hold.busy.length === 0);
  const one = (now.awayClasses || [])[0]?.id;
  const had = (now.away?.allow || []).includes(one);
  await set(`away:${one}`, String(!had));
  await T.until('cru: one thing it may do', (p) => V(p).allow.includes(one) === !had && V(p).hold.busy.length === 0);
  now = await saved();
  t.check('cru: the server keeps that, with the rest as it was', now.away.on === true && now.away.allow.includes(one) === !had && now.away.allow.length === was.away.allow.length + (had ? -1 : 1), now.away);

  // ─── Refused: it goes back, with the reason under it ───
  await api('POST', '/api/voice/kid/pin', { pin: '2468' });
  await api('POST', '/api/voice/kid/start', { minutes: 5 });
  const vol = V(await T.state()).volume;
  await set('volume', '40');
  p = await T.until('cru: refused while kid mode runs, with the server\'s words under the row', (p) => /Kid mode is on/.test(V(p).hold.errors.volume || ''));
  t.check('cru: …and it shows what is saved', p && V(p).volume === vol, p && V(p).volume);
  await api('POST', '/api/voice/kid/end', {});
  await t.sleep(500);
  await set('volume', '85');
  await T.until('cru: taken now, the words gone', (p) => V(p).volume === '85' && !V(p).hold.errors.volume);

  // ─── Spending limits (H9) ───
  await field('monthlyLimitUsd', 'lots');
  await field('billingDay', '40');
  await set('save-limits');
  p = await T.until('cru: a bad limit and a bad day are errors under their boxes', (p) => V(p).wrong[0] === 'Enter a number' && V(p).wrong[1] === 'Enter a day, 1 to 31');
  now = await saved();
  t.check('cru: …and nothing was sent', now.monthlyLimitUsd === was.monthlyLimitUsd && now.billingDay === was.billingDay, now);
  // Leaving with it asks; Stay keeps the words.
  await T.act('settings-open', 'pin');
  await T.until('cru: leaving with a change asks', (p) => /Leave/.test(p.dialog?.title || ''));
  await T.dialog(false);
  p = await T.until('cru: Stay keeps the page and the words', (p) => !p.dialog && p.areas.ops.settings.page === 'voice' && V(p).limits[0] === 'lots');
  await field('monthlyLimitUsd', '12.5');
  await field('billingDay', '9');
  await field('deepgramLimitUsd', '');
  await set('save-limits');
  await T.until('cru: right ones are saved', (p) => V(p).dirty === false && V(p).limits[0] === '12.5' && V(p).limits[2] === '');
  now = await saved();
  t.check('cru: a blank limit stops nothing', now.monthlyLimitUsd === 12.5 && now.billingDay === 9 && now.deepgramLimitUsd === 100000 && now.deepgramLimitReached === false, now);
  // Keys never touch the limits, saved or being typed.
  await field('deepgramLimitUsd', '3');
  await field('deepgramKey', 'not-a-real-key');
  await set('save-keys');
  p = await T.until('cru: a key is saved and its box is empty', (p) => V(p).keys[1] === true && V(p).typed[1] === false);
  t.check('cru: …the limit being typed stands', p && V(p).limits[2] === '3' && V(p).limits[0] === '12.5', p && V(p).limits);
  now = await saved();
  t.check('cru: …and the saved ones too', now.monthlyLimitUsd === 12.5 && now.deepgramLimitUsd === 100000 && now.billingDay === 9, now);
  t.check('cru: no key is ever told', !JSON.stringify(await T.state()).includes('not-a-real-key'));
  await field('deepgramLimitUsd', '');

  // ─── The voices, a step further in ───
  await set('voices');
  await T.until('cru: the voices are a step further in', (p) => V(p).voices.open);
  await t.sleep(400);
  await T.snap('settings-voice-voices');
  await T.act('settings-back');
  await T.until('cru: Back is Cru\'s page', (p) => !V(p).voices.open && p.areas.ops.settings.page === 'voice');

  // ─── What wakes Cru ───
  const w = (p) => V(p).wakes;
  p = await T.until('cru: tickers and triggers are there after a good answer', (p) => w(p).shown === true);
  const list = (await api('GET', '/api/voice/wakeups')).body;
  const beat = list.tickers.find((x) => x.builtin);
  if (p && beat) {
    const row = w(p).rows.find((r) => r.id === beat.id);
    t.check('cru: the heartbeat has the server\'s summary and no bin', !!row && row.desc.startsWith(beat.summary) && row.bin === false, row);
    await set('wake', beat.id, String(!beat.enabled));
    await T.until('cru: switched', (p) => w(p).rows.find((r) => r.id === beat.id).on === !beat.enabled && w(p).hold.busy.length === 0);
    t.check('cru: the server has it', (await api('GET', '/api/voice/wakeups')).body.tickers.find((x) => x.id === beat.id).enabled === !beat.enabled);
    await api('POST', '/api/voice/wakeups', { id: beat.id, action: beat.enabled ? 'enable' : 'disable' });
    await T.until('cru: changed elsewhere, it is here at once', (p) => w(p).rows.find((r) => r.id === beat.id).on === beat.enabled);
  }
  // Stop everything pauses them and switches "On its own" off.
  await set('stop');
  await T.until('cru: Stop everything asks', (p) => /Stop everything Cru does/.test(p.dialog?.title || ''));
  await T.dialog(true);
  await T.until('cru: …and stops', (p) => V(p).away === false && !p.dialog);

  // ─── The notebook ───
  await set('memory', 'fresh');
  await T.until('cru: a fresh conversation', (p) => /fresh conversation/.test(p.toast || ''));
  await set('memory', 'find', 'quillwort');
  await T.until('cru: nothing found is said', (p) => V(p).memory.found?.for === 'quillwort' && V(p).memory.found.n === 0);
  await set('memory', 'find', '');
  await T.until('cru: an empty search shows nothing', (p) => V(p).memory.found === null);
  p = await T.state();
  t.check('cru: the notebook\'s line', /things remembered\. Meaning search: /.test(V(p).memory.words), V(p).memory);

  // ─── Push to talk ───
  await set('ptt');
  await T.until('cru: Change waits for the keys', (p) => V(p).taking);
  await T.key('k', ['ctrl', 'alt']);
  await T.until('cru: Ctrl+Alt+K it is', (p) => V(p).ptt === 'Ctrl+Alt+K' && !V(p).taking);
  await set('ptt-usual');
  await T.until('cru: and the usual ones again', (p) => V(p).ptt === 'Ctrl+Space');
  await still('Cru\'s page once used');

  await kid(T, t, still);
}

/** Kid mode's page. Its own screen over the window is desktop/kid.mjs's. */
async function kid(T, t, still) {
  const api = T.api.http;
  const K = (p) => (p.areas.ops.settings.pages || {}).kid || {};
  const set = (n, ...a) => T.act('settings-do', n, ...a);
  const saved = async () => (await api('GET', '/api/voice/settings')).body;
  const tells = async () => (await api('GET', '/api/voice/kid')).body;
  const idle = (p) => K(p).hold?.busy.length === 0;

  // ─── No PIN: it cannot start, and its page opens the PIN's ───
  await api('POST', '/api/voice/kid/pin', { remove: true });
  await T.act('settings-open', 'kid');
  let p = await T.until('kid: the page opens alone and is read', (p) => K(p).hold?.read === 'ready' && K(p).progress.hold.read === 'ready' && K(p).games.shown);
  if (!p) return;
  t.check('kid: no PIN yet', K(p).pinSet === false && K(p).on === false, K(p));
  await set('start');
  await t.sleep(400);
  t.check('kid: without a PIN it does not start', (await tells()).on === false);
  await T.snap('settings-kid-no-pin');
  await set('pin');
  await T.until('kid: "Uses your PIN" opens the PIN\'s page', (p) => p.areas.ops.settings.page === 'pin');
  await set('pin');
  await set('form', 'pin', '2468');
  await set('form', 'ok');
  await T.until('kid: a PIN is set there', (p) => (p.areas.ops.settings.pages.pin || {}).set === true && !p.dialog);
  await T.act('settings-open', 'kid');
  await T.until('kid: and known here', (p) => K(p).pinSet === true);

  // ─── Its rows save at once ───
  await set('kidChattiness', 'chatty');
  await set('kidVoice', 'flux-cole-en');
  await set('kidPauseMs', '4000');
  await set('kidReflex', 'false');
  await set('from', '02:30');
  await set('to', '06:00');
  await set('improve', 'false');
  p = await T.until('kid: seven choices at once, all kept', (p) => idle(p) && K(p).chattiness === 'chatty' && K(p).voice === 'flux-cole-en' && K(p).pause === '4000' && K(p).reflex === false && K(p).from === '02:30' && K(p).to === '06:00' && K(p).improve === false);
  let now = await saved();
  t.check('kid: the server keeps them', now.kidChattiness === 'chatty' && now.kidVoice === 'flux-cole-en' && now.kidPauseMs === 4000 && now.kidReflex === false && now.kidGames.from === '02:30' && now.kidGames.to === '06:00' && now.kidGames.improve === false, now.kidGames);

  // ─── The parent's name, the notebook, progress and the games ───
  await set('name');
  await set('form', 'name', 'x'.repeat(61));
  await set('form', 'ok');
  p = await T.until('kid: a name too long is said', (p) => JSON.stringify(K(p).form || '').includes('At most 60 letters'));
  await set('form', 'name', 'Baba');
  await set('form', 'ok');
  await T.until('kid: the name is kept, and stands in the instructions', (p) => K(p).name === 'Baba' && /What the child calls you: Baba/.test(K(p).told));
  await set('progress', 'range', 'week');
  await T.until('kid: progress over a week', (p) => K(p).progress.range === 'week' && K(p).progress.hold.read === 'ready');
  await set('progress', 'reset');
  await T.until('kid: Reset asks', (p) => p.dialog?.title === 'Reset the progress?');
  await T.dialog(true);
  await T.until('kid: …and is done', (p) => !p.dialog && /Progress reset/.test(p.toast || ''));
  const game = K(p).games.rows[0];
  if (game) {
    await set('game', game.id, String(!game.on));
    await T.until('kid: a game switched', (p) => K(p).games.rows[0].on === !game.on && K(p).games.hold.busy.length === 0);
    t.check('kid: the server has it', (await api('GET', '/api/voice/kid/games')).body.games.find((g) => g.id === game.id).enabled === !game.on);
    await set('game', game.id, String(game.on));
  } else t.check('kid: the server has games', false, K(p).games);
  await set('clear');
  await T.until('kid: Clear asks', (p) => p.dialog?.title === 'Clear what kid Cru remembers?');
  await T.dialog(true);
  await T.until('kid: …and clears', (p) => !p.dialog && K(p).remembers === 'Nothing yet');
  await still('Kid mode\'s page');
  await T.snap('settings-kid');

  // ─── On, on another screen: the note, and the rest off ───
  // (From a browser's own kid screen: that browser shows it. A start that says nothing of where it comes from goes
  // to the PC client used last, this one, since next-2.md D.)
  await fetch(T.SERVER + '/api/voice/kid/start', { method: 'POST', body: JSON.stringify({ by: 'screen' }),
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + T.session.token, 'x-crundi-client': 'web/1.21.11' } });
  // Where first, in the web's words (F57).
  p = await T.until('kid: started elsewhere, its note is here', (p) => K(p).on === true && /^In a browser \u00b7 0 min/.test(K(p).note?.line || ''));
  t.check('kid: this window is not the kid screen', p && p.areas.desktop.kid.on === false, p && p.areas.desktop.kid);
  await set('kidVoice', '');
  await set('game', game?.id, 'false');
  await set('name');
  p = await T.until('kid: what the server refuses then is off, and the name says why', (p) => /End kid mode first/.test(p.toast || '') && K(p).voice === 'flux-cole-en' && idle(p) && !p.dialog);
  t.check('kid: what was read of the child stays', p && K(p).name === 'Baba' && /Baba/.test(K(p).told), p && K(p).name);
  await set('note', 'pause');
  await T.until('kid: Pause', (p) => K(p).note?.paused === true && / · paused$/.test(K(p).note.line) && !K(p).note.going);
  await set('note', 'pause');
  await T.until('kid: Resume', (p) => K(p).note?.paused === false && !K(p).note.going);
  // Two quick presses, in one turn of the UI (T.many): two commands apart could be two presses with the
  // first's answer between them, and then 30 would be right.
  await T.many(['ops:settings-do', 'note', 'time'], ['ops:settings-do', 'note', 'time']);
  await T.until('kid: two quick presses of Add 15 min are 15', (p) => /\+15 added/.test(K(p).note?.line || '') && !K(p).note.going);
  t.check('kid: …at the server too', (await tells()).extraMinutes === 15);
  await T.snap('settings-kid-running');
  await set('note', 'end');
  await T.until('kid: End asks', (p) => /End kid mode on the kid screen now/.test(p.dialog?.title || ''));
  await T.dialog(true);
  await T.until('kid: ended, the note gone', (p) => K(p).on === false && !K(p).note && !p.dialog);

  // ─── Started here: the kid screen is this window ───
  await set('start');
  await T.until('kid: Start opens the kid screen here', (p) => p.areas.desktop.kid.on === true);
  await api('POST', '/api/voice/kid/end', {});
  await T.until('kid: ended from the phone, the window is back on the page', (p) => p.areas.desktop.kid.on === false && K(p).on === false && p.areas.ops.settings.page === 'kid');
}
