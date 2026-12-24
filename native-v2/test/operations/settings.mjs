// operations.mjs's "settings" section: run(T, t) with T from t.begin('ops') (test/lib.mjs).
// The Settings tab against the test server (only the test server's settings
// change): each page of the list opened and still for 3 s; what is typed on
// one page stays while another is saved, and leaving it asks; then page by
// page: Updates, System prompt, Notifications, Sign-in (the password, the
// Telegram bot, Google's dialog, a method's switch refused), Phone app, the
// signed-in devices, Configuration, Usage and idle panes, Cru's page, This PC.
// A server without some of it: settings-older.mjs.

import { totpNow } from '../../../src/auth-password.js';

const st = (p) => p.areas.ops.settings;
/** A page's own state; only a page that was opened has one. */
const pg = (p, id) => st(p).pages?.[id] || {};
/** The pages this section answers for. */
const PAGES = ['server', 'config', 'chats', 'prompt', 'general', 'notifications', 'signin', 'sessions', 'phone', 'device'];
// The shell's bars draw on the server's own pushes (operations.mjs, idle).
const SHELL = ['top-bar', 'sidebar', 'project-bar', 'meters', 'top-right', 'conn-badge', 'reconn-line'];

/** A throwaway sign-in for the "revoke a device" step, so the test's own API session is never the one revoked.
 * A code is good once: on a refusal, wait for the next 30 s window and try again. Returns its session id. */
async function spareSession(T) {
  for (let i = 0; i < 2; i++) {
    const r = await T.api.http('POST', '/api/auth/password', { password: T.password, code: totpNow(T.secret) });
    if (r.body?.token) {
      const s = await T.api.http('GET', '/api/auth/sessions', null, r.body.token);
      return (s.body?.sessions || []).find((x) => x.current)?.id || '';
    }
    await new Promise((res) => setTimeout(res, 31000 - (Date.now() % 30000)));
  }
  return '';
}

/** Nothing drawn for 3 s: no frame, no view's counter moving but the shell's own. */
export async function still(T, t, what) {
  await T.ui('toasts-clear');
  await T.settle(1000, 8000);
  const r0 = (await T.state()).renders || {}, m = T.frames.mark();
  await t.sleep(3000);
  const f = T.frames.since(m), r1 = (await T.state()).renders || {};
  const moved = Object.keys(r1).filter((k) => r1[k] !== (r0[k] ?? 0)), shell = SHELL.reduce((n, k) => n + ((r1[k] ?? 0) - (r0[k] ?? 0)), 0);
  t.check(what, moved.every((k) => SHELL.includes(k)) && f.frames <= shell, { moved, frames: f.frames });
}

export async function run(T, t) {
  const api = T.api.http;
  const open = (page) => T.act('settings-open', page);
  const press = (...a) => T.act('settings-do', ...a);
  const type = (box, text) => T.act('settings-field', box, text);
  const ready = (id) => T.until(`settings: ${id} is on show`, (p) => st(p).page === id && ['data', 'error'].includes(pg(p, id).state));
  const spare = await spareSession(T);
  t.check('settings: a spare sign-in to revoke later', !!spare);
  await T.ui('tab', 'settings');
  let p = await T.until('settings: the tab opens on the first page', (p) => st(p).state === 'data' && st(p).page === 'server');
  if (!p) return;
  t.check('settings: the pages this server has', PAGES.every((id) => st(p).list.some((r) => r.id === id)), st(p).list);
  t.check('settings: a page that was not opened was not made', !st(p).pages.phone && !st(p).pages.config, Object.keys(st(p).pages));

  // Each page alone: it opens, it reads, and then it is still.
  for (const id of PAGES) {
    await open(id);
    p = await ready(id);
    if (!p) continue;
    t.check(`settings: ${id} was read`, pg(p, id).state === 'data', pg(p, id));
    await still(T, t, `settings: ${id} draws nothing for 3 s`);
  }
  await T.snap('settings-device');

  // Typed on one page, another one saved: the text is still there (H9).
  await open('prompt');
  await ready('prompt');
  await type('sysprompt', 'Not saved yet.');
  p = await T.until('settings: the page knows it is touched', (p) => st(p).dirty === true);
  // (The letters' own drawing first: it can come after the state says it.)
  await T.settle(600, 6000);
  let was = (await T.state()).renders || {};
  await press('set-newline-key', '1');
  await T.until('settings: This PC keeps its choice behind it', (p) => pg(p, 'device').newlineKey === 1);
  let r = (await T.state()).renders || {};
  t.check('settings: a write on This PC draws no other page', r['settings-prompt'] === was['settings-prompt'], [was['settings-prompt'], r['settings-prompt']]);
  await press('set-newline-key', '0');
  await press('notify-pref', 'finished', 'never');
  await T.until('settings: the server took a choice of Notifications', (p) => pg(p, 'notifications').events?.finished === 'never');
  await t.sleep(600);
  p = await T.props();
  t.check('settings: what was typed is still there', pg(p, 'prompt').all === 'Not saved yet.' && st(p).page === 'prompt', pg(p, 'prompt'));

  // Leaving with a change asks; Stay keeps it, Leave drops it.
  await open('server');
  p = await T.until('settings: leaving with a change asks', (p) => p.dialog?.title === 'Leave this page?');
  if (p) t.check('settings: the page stands behind the question', st(p).page === 'prompt', st(p).page);
  await T.dialog(false);
  p = await T.until('settings: Stay stays, the text kept', (p) => !p.dialog && st(p).page === 'prompt' && pg(p, 'prompt').all === 'Not saved yet.');
  await open('server');
  await T.until('settings: it asks again', (p) => p.dialog?.title === 'Leave this page?');
  await T.dialog(true);
  p = await T.until('settings: Leave goes there, the text dropped', (p) => !p.dialog && st(p).page === 'server' && pg(p, 'prompt').all !== 'Not saved yet.');
  // Another tab and back asks for nothing, and the page is the one that was open.
  await T.ui('tab', 'kanban');
  await t.sleep(400);
  await T.ui('tab', 'settings');
  await t.sleep(400);
  p = await T.props();
  t.check('settings: another tab and back: the same page, no question', st(p).page === 'server' && !p.dialog, [st(p).page, p.dialog]);

  // Back on the tab after a while, the page is read again; what is typed stays (Farhan, 2026-12-24).
  const away = async (text) => {
    await T.ui('tab', 'kanban');
    await api('POST', '/api/settings', { systemPrompt: text });
    await t.sleep(5500);
    await T.ui('tab', 'settings');
  };
  await open('prompt');
  await ready('prompt');
  await away('From another device.');
  await T.until('settings: back on the tab, it shows what was changed elsewhere', (p) => st(p).page === 'prompt' && pg(p, 'prompt').all === 'From another device.' && st(p).dirty === false);
  await still(T, t, 'settings: read again once, then nothing is drawn for 3 s');
  await type('sysprompt', 'Typed here.');
  await away('And once more.');
  await t.sleep(1500);
  p = await T.props();
  t.check('settings: what is typed and not saved stays', pg(p, 'prompt').all === 'Typed here.' && st(p).dirty === true, pg(p, 'prompt'));
  await open('server');
  await T.until('settings: and leaving it asks', (p) => p.dialog?.title === 'Leave this page?');
  await T.dialog(true);
  await T.until('settings: Leave goes on', (p) => !p.dialog && st(p).page === 'server');

  // Updates: Crundi and Claude Code.
  p = await T.until('settings: the server and Claude Code are read', (p) => pg(p, 'server').body === 'data' && pg(p, 'server').claude.body !== 'loading');
  if (p) {
    t.check('settings: the server version', /^\d+\.\d+/.test(pg(p, 'server').version), pg(p, 'server'));
    const u = (await api('GET', '/api/update/status')).body;
    t.check('settings: Restart is offered where the server can', pg(p, 'server').canRestart === u?.canRestart, [pg(p, 'server').canRestart, u?.canRestart]);
    t.check('settings: Claude Code’s version', pg(p, 'server').claude.version.length > 0, pg(p, 'server').claude);
  }
  await T.snap('settings-server');
  // Dev asks first; Cancel keeps production.
  await press('srv-set-channel', '1');
  await T.until('settings: switching to dev asks first', (p) => /dev releases/.test(p.dialog?.title || ''));
  await T.dialog(false);
  await T.until('settings: Cancel keeps production', (p) => pg(p, 'server').channel === 'production' && !p.dialog);
  // Restart asks first (and is cancelled: the server stays up).
  await press('restart');
  await T.until('settings: Restart asks first', (p) => p.dialog?.title === 'Restart the server?');
  await T.dialog(false);

  // What's new: its row opens the whole tour (the tour itself is the extras screen's); no page of its own.
  await open('whatsnew');
  if (await T.until('settings: What’s new opens the tour', (p) => p.areas.ops.extras.wn?.all === true, 10000)) {
    await T.act('extras-wn-close', 'done');
    p = await T.until('settings: the tour closes', (p) => p.areas.ops.extras.wn === null, 5000);
    if (p) t.check('settings: the page behind it is the one that was open', st(p).page === 'server', st(p).page);
  }

  // Claude: the system prompts (everywhere, and the open project's).
  await open('sysprompt');
  p = await T.until('settings: the project prompt is offered for the open project', (p) => st(p).page === 'prompt' && pg(p, 'prompt').project === 'Demo');
  await type('sysprompt', 'Prefer small commits.');
  await type('proj-sysprompt', 'Never push to main.');
  p = await T.props();
  t.check('settings: each box counts its characters', /^21 /.test(pg(p, 'prompt').count) && /^19 /.test(pg(p, 'prompt').projectCount), pg(p, 'prompt'));
  await press('save-prompts');
  await T.until('settings: saved: new chats start with it', (p) => /New chats start with it/.test(p.toast || '') && st(p).dirty === false);
  let s = await api('GET', '/api/settings');
  t.check('settings: the server keeps the prompt', s.body?.systemPrompt === 'Prefer small commits.', s.body?.systemPrompt);
  const projs = await api('GET', '/api/projects');
  const demo = (projs.body?.projects || projs.body || []).find?.((x) => x.alias === 'demo');
  t.check('settings: the project keeps its prompt', !demo || demo.systemPrompt === 'Never push to main.', demo);

  // Notifications: a choice applies at once; the ways.
  await open('notify');
  p = await T.until('settings: the choices and the ways', (p) => st(p).page === 'notifications' && Object.keys(pg(p, 'notifications').events || {}).length > 10 && pg(p, 'notifications').channels.length > 0);
  if (p) {
    const n = pg(p, 'notifications'), inbox = n.channels.find((c) => c.id === 'inbox');
    t.check('settings: the inbox is always on, its switch locked', inbox && inbox.enabled && !inbox.canToggle, inbox);
    t.check('settings: Telegram says how its bot stands', n.channels.find((c) => c.id === 'telegram')?.bot === 'Not set up', n.channels);
    t.check('settings: the choice made behind another page shows', n.events.finished === 'never', n.events);
  }
  await press('notify-pref', 'finished', 'always');
  await T.until('settings: a choice shows at once', (p) => pg(p, 'notifications').events.finished === 'always');
  for (let i = 0; i < 20; i++) { s = await api('GET', '/api/settings'); if (s.body?.notifyPrefs?.finished === 'always') break; await t.sleep(250); }
  t.check('settings: the server has the new choice', s.body?.notifyPrefs?.finished === 'always', s.body?.notifyPrefs);
  await T.snap('settings-notifications');
  // The bot is set up under Sign-in: its row goes there.
  await press('goto-signin-telegram');
  await T.until('settings: the Telegram row opens Sign-in', (p) => st(p).page === 'signin');

  // Access: Sign-in.
  const m = (p, k) => pg(p, 'signin').methods?.[k] || {};
  p = await T.until('settings: the sign-in methods', (p) => m(p, 'password').on === true && !!m(p, 'google').words);
  if (p) {
    t.check('settings: Telegram is not set up, and can be', m(p, 'telegram').words === 'Not set up' && m(p, 'telegram').next === 'Set up', m(p, 'telegram'));
    t.check('settings: Google not set up, its switch locked', m(p, 'google').can === false && m(p, 'google').words === 'Not set up', m(p, 'google'));
  }
  await T.snap('settings-signin');
  // The last method can't be turned off: the server says why, at the row.
  await press('method-toggle', 'password', 'false');
  p = await T.until('settings: turning off the only method is refused, and says why', (p) => !!m(p, 'password').why);
  t.check('settings: the password switch stays on', !!p && m(p, 'password').on === true, p && m(p, 'password'));
  // An empty password: the dialog waits, nothing is sent.
  await press('set-password');
  p = await T.until('settings: Change opens the password dialog', (p) => st(p).form?.title === 'Change the password');
  await press('form-ok');
  p = await T.props();
  t.check('settings: an empty password is not sent', st(p).form?.waits === true && !st(p).form.busy, st(p).form);
  await type('new-password', 'too short');
  p = await T.until('settings: a short one says how long', (p) => st(p).form?.fields['new-password'].why === 'At least 12 characters');
  await press('form-cancel');
  await T.until('settings: Cancel closes it', (p) => !st(p).form);
  // Google: the dialog holds the address to give Google; saved, it says to test.
  await press('oauth-save', 'google');
  p = await T.until('settings: Google’s dialog', (p) => st(p).form?.title === 'Google');
  if (p) t.check('settings: the callback address', st(p).form.above.some((x) => /\/api\/auth\/oauth\/google\/callback$/.test(x)), st(p).form.above);
  await type('google-id', 'test-client.apps.googleusercontent.com');
  await type('google-secret', 'test-secret');
  await type('google-allowed', 'me@example.com');
  p = await T.props();
  t.check('settings: a secret is never told whole', !JSON.stringify(st(p).form).includes('test-secret'), st(p).form);
  await press('form-ok');
  p = await T.until('settings: Google saved, not tested: Test is next', (p) => !st(p).form && m(p, 'google').next === 'Test');
  if (p) t.check('settings: the saved client id shows, the switch waits for the test', pg(p, 'signin').googleId === 'test-client.apps.googleusercontent.com' && m(p, 'google').can === false, pg(p, 'signin'));
  await press('oauth-clear', 'google');
  await T.until('settings: Remove asks first', (p) => p.dialog?.title === 'Remove Google sign-in?' && /forgotten/.test(p.dialog.intro));
  await T.dialog(true);
  await T.until('settings: Google removed', (p) => !p.dialog && m(p, 'google').words === 'Not set up');
  // Telegram: a username with no token is refused, and the dialog says why.
  await type('tg-user', 'someone');
  await press('form-ok');
  await T.until('settings: Telegram wants the bot’s token', (p) => /bot token/.test(st(p).form?.alert || '') && !st(p).form.busy);
  await press('form-cancel');
  await T.until('settings: Cancel closes Telegram’s dialog', (p) => !st(p).form);
  // A new password: the authenticator's new code shows once, and leaving says so.
  await type('new-password', 'a-brand-new-password-123');
  await press('form-ok');
  p = await T.until('settings: the authenticator’s new code shows', (p) => !st(p).form && pg(p, 'signin').code === true);
  await open('phone');
  await T.until('settings: leaving it says it is not shown again', (p) => p.dialog?.title === 'Leave this page?' && /not shown again/.test(p.dialog.message || p.dialog.intro));
  await T.dialog(false);
  await press('have-code');
  await T.until('settings: once it is taken down, it goes', (p) => pg(p, 'signin').code === false && st(p).dirty === false);

  // Phone app: the push key; the pairing dialog (this server is localhost: it says so).
  await open('phone');
  p = await ready('phone');
  if (p) t.check('settings: no key yet, who to ask', pg(p, 'phone').hasKey === false && pg(p, 'phone').key.length > 0 && pg(p, 'phone').note.length > 0, pg(p, 'phone'));
  await press('phone-connect');
  p = await T.until('settings: Connect a phone opens and answers', (p) => st(p).pairing && (st(p).pairing.picture || /cannot reach/.test(st(p).pairing.line)));
  if (p) t.check('settings: New code is offered after the refusal', st(p).pairing.acts.includes('New code'), st(p).pairing);
  await press('pair-close');
  await T.until('settings: Close closes it', (p) => !st(p).pairing);

  // The signed-in devices, another one signed out.
  await open('session');
  await ready('sessions');
  await press('sess-toggle');
  p = await T.until('settings: the devices', (p) => pg(p, 'sessions').rows?.length >= 2);
  if (p) {
    t.check('settings: this device is marked', pg(p, 'sessions').rows.some((r) => r.current), pg(p, 'sessions').rows);
    t.check('settings: the others are counted', pg(p, 'sessions').others >= 1, pg(p, 'sessions'));
  }
  const other = p && pg(p, 'sessions').rows.find((r) => r.id === spare);
  t.check('settings: the spare one is among them', !!other, p && pg(p, 'sessions').rows);
  if (other) {
    await press('sess-revoke', other.id);
    p = await T.until('settings: revoking asks first', (p) => !!p.dialog);
    await T.dialog(true);
    await T.until('settings: the device is gone', (p) => !p.dialog && !pg(p, 'sessions').rows.some((r) => r.id === other.id));
  }

  // Configuration: saved; read when the server starts.
  await open('config');
  p = await T.until('settings: the .env path', (p) => /\.env$/.test(pg(p, 'config').envPath || ''));
  await type('tunnel-url', 'https://crundi.example.com');
  await press('save-config');
  await T.until('settings: saved: the server reads it when it starts', (p) => pg(p, 'config').saved === true && st(p).dirty === false);
  await T.snap('settings-config');
  s = await api('GET', '/api/settings');
  t.check('settings: the .env has the URL', s.body?.settings?.CLOUDFLARE_TUNNEL_URL === 'https://crundi.example.com', s.body?.settings);

  // Usage and idle panes (the server's).
  await open('general');
  await ready('general');
  await type('autopark', '5');
  await press('autopark-commit');
  p = await T.until('settings: below the least is refused, at its row', (p) => /minutes or more/.test(pg(p, 'general').autoparkWhy));
  s = await api('GET', '/api/settings');
  t.check('settings: nothing was sent', s.body?.autoParkMinutes === 60, s.body?.autoParkMinutes);
  await type('autopark', '30');
  await press('autopark-commit');
  await T.until('settings: "Idle panes close after 30 minutes"', (p) => /after 30 minutes/.test(p.toast || '') && !pg(p, 'general').autoparkWhy);
  s = await api('GET', '/api/settings');
  t.check('settings: the server keeps 30', s.body?.autoParkMinutes === 30, s.body?.autoParkMinutes);

  // Cru: the server's settings.
  await open('voice');
  p = await T.until('settings: Cru’s settings load', (p) => st(p).voice.shown && st(p).voice.models > 0);
  if (p) t.check('settings: the spending line', /^Claude API: \$/.test(st(p).voice.spend), st(p).voice.spend);
  await press('vs-pick', 'model', '1');
  await T.until('settings: the model is saved', (p) => /Model saved/.test(st(p).voice.status));
  let vs = await api('GET', '/api/voice/settings');
  t.check('settings: the server has the new model', vs.body?.model === 'claude-sonnet-5-5', vs.body?.model);
  await type('vs-limit', '60');
  await press('vs-save-spend');
  await T.until('settings: spending saved', (p) => st(p).voice.spendNote === 'Saved');
  await press('vs-save-keys');
  await T.until('settings: "Type a key to change it"', (p) => /Type a key/.test(st(p).voice.keysNote));

  // This PC (this client).
  await open('desktop');
  await ready('device');
  await press('launch-toggle', 'true');
  await T.until('settings: it starts with the system', (p) => pg(p, 'device').launch === true);
  await press('launch-toggle', 'false');
  await T.until('settings: and off again', (p) => pg(p, 'device').launch === false);
  await press('upd-set-channel', '1');
  await T.until('settings: the app’s dev channel asks first', (p) => p.dialog?.title === 'Switch the PC app to dev releases?');
  await T.dialog(true);
  await T.until('settings: the app follows dev', (p) => pg(p, 'device').channel === 1);
  await press('upd-set-channel', '0');
  await T.until('settings: and production again', (p) => pg(p, 'device').channel === 0);
  await open('server');
}
