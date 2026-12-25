// The chat's composer (docs/build/redesign-8-2.md 9.1 to 9.4, 9.8; DS ›
// Composer bar): the box and its bar (Attach, the mode and model pills, the
// send key, Voice, Stop, Send with Send later's chevron), the Enter switch,
// Send / Queue and Stop, queueing while Claude works (handed over) and while
// it needs input (held), the slash list (/btw where the server has an aside),
// the mode menu (a choice shown at once, the reason on an unavailable one,
// "Use as default for new chats"), the model menu and its effort and
// auto-compact submenus, two uploads at once and a failed one with Retry on
// the alert line, Send later (its menu, a row, Edit that never sends twice,
// "and N more" and the project's list, the picker), secrets, saved drafts
// across the pane's rebuild, the composer at 345 and 340 wide (its folds,
// every part still working), Settings › New chats, the exited state; and
// that a streaming chat never redraws its composer.
//
// Run as test/lib.mjs says, on a FRESH tools/stub-server.sh <port> (its
// chats run tools/claude-stub.mjs):
//   CRUNDI_TEST_SERVER=http://localhost:4883 CRUNDI_TEST_PORT=4888 NATIVE_BIN=… \
//     xvfb-run -a -s "-screen 0 1440x900x24" node native-v2/test/chat-composer.mjs

import * as t from './lib.mjs';
import { writeFileSync, readFileSync, readdirSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// The upload rows are watched under way: uploads go at 96 KB/s; bad.txt's
// upload is answered with a 500 "Disk full." (attach.rs).
process.env.CRUNDI_TEST_UPLOAD_KBPS = process.env.CRUNDI_TEST_UPLOAD_KBPS || '96';
process.env.CRUNDI_TEST_UPLOAD_FAIL = 'bad.txt';
const T = await t.begin('chat-composer');
const A = 'chat-composer';
const C = async () => (await T.state()).composer || {};
const until = async (what, f, ms) => (await T.until(what, (s) => f(s.composer || {}, s), ms))?.composer || null;
const menu = async () => (await T.state()).shellMenu || null;
/** The open menu's row whose label starts with `words`: its id. */
const rowOf = async (words) => (await menu())?.items?.find((i) => i.label.startsWith(words)) || null;
const pick = async (words) => { const r = await rowOf(words); t.check(`the menu has "${words}"`, !!r, (await menu())?.items?.map((i) => i.label)); return r ? T.ui('menu-pick', r.id) : null; };
const press = async (words) => { const f = await T.ui('find', words); if (f?.ok) await T.mouse('click', f.x + f.w / 2, f.y + f.h / 2); return f?.ok; };

await T.ui('new-chat');
await until('a chat pane with its composer', (c) => c.state === 'idle');
await t.sleep(600);
let c = await C();
t.check('at rest: "Message Claude"', c.placeholder === 'Message Claude', c);
t.check('at rest: Send, no Stop, idle', c.send === 'Send' && !c.stop && c.state === 'idle', c);
t.check('at rest: the mode pill in Manual', c.modeKey === 'default' && c.mode === 'Manual', c);
t.check('wide: nothing folded', c.folds && !c.folds.keys && !c.folds.meter, c.folds);
t.check('the mic is hidden without voice on the server', c.mic === false, c);
t.check('no alert line', c.alert === null, c.alert);
await T.snap(A, 'rest');

// ─── A streaming chat never redraws its composer ───
// (Measured before the box ever has the focus: a focused box's caret
// blinks, which redraws it about twice a second, streaming or not.)
await T.ui('composer-text', 'Reply with three hundred numbers in words.');
await T.ui('composer-send');
await until('a long reply streams', (c) => c.state === 'working');
await t.sleep(800);
const r0 = (await T.state()).renders || {};
const b0 = (await T.state()).batches;
await t.sleep(2500);
const s2 = await T.state();
const r1 = s2.renders || {};
const drew = Object.fromEntries(Object.keys(r1).map((k) => [k, (r1[k] || 0) - (r0[k] || 0)]));
console.log('views rendered while a chat streams:', JSON.stringify(drew), 'batches', s2.batches - b0);
t.check('the log streams meanwhile', (drew.log || 0) > 5 && s2.batches - b0 > 5, drew);
t.check('a streaming chat never redraws its composer', !drew.composer, drew);
c = await C();
t.check('working: "Queue a message, it goes in after this step", Queue and Stop', c.placeholder === 'Queue a message, it goes in after this step' && c.send === 'Queue' && c.stop, c);
await until('the reply ends', (c) => c.state === 'idle', 30000);

// ─── The Enter switch ───
await T.ui('chat-enter', 'newline');
c = await until('the switch: Ctrl+Enter sends', (c) => c.enter === 'newline');
await T.ui('composer-focus');
await T.key('one');
await T.key('Return');
await T.key('two');
c = await C();
t.check('Ctrl+Enter mode: Enter makes a newline (nothing sent)', c.text === 'one\ntwo' && c.state === 'idle', c);
await T.snap(A, 'enter-newline');
await T.ui('chat-enter', 'enter');
await until('the switch back: Enter sends', (c) => c.enter === 'enter');
await T.key('Return', ['shift']);
c = await C();
t.check('Enter mode: Shift+Enter makes a newline', c.text === 'one\ntwo\n', c);
await T.ui('composer-text', '');
await T.key('Return');
c = await C();
t.check('a blank box: Enter does nothing', c.text === '' && c.state === 'idle', c);

// ─── Send ───
await T.key('Reply with a single word: hello');
await T.key('Return');
c = await C();
// (The stub can answer a one-word reply before the state is read: working, or already done.)
t.check('Enter sends: the box empties, working at once (Queue, Stop)', c.text === '' && ((c.state === 'working' && c.send === 'Queue' && c.stop) || c.state === 'idle'), c);
c = await until('the reply ends: idle, the model known', (c) => c.state === 'idle' && c.model === 'claude-stub', 30000);

// ─── Queueing while it works ───
await T.ui('composer-text', 'Reply with three hundred numbers in words.');
await T.ui('composer-send');
await until('a long reply streams', (c) => c.state === 'working');
await T.ui('stub', 'send', JSON.stringify({ ok: true, injected: true, uuid: 'u-1' }));
await T.ui('composer-text', 'and then this');
await T.ui('composer-send');
c = await C();
t.check('sent while working: handed over (the slate drawer), the box empty', c.qSent === 'and then this' && c.text === '', c);
await T.ui('composer-event', JSON.stringify({ type: 'queued-state', uuid: 'u-1', state: 'queued' }));
c = await until('the CLI holds it: it can be taken back', (c) => c.qSentKind === 'recallable');
await T.snap(A, 'queued-sent');
await T.ui('stub', 'cancel-queued', JSON.stringify({ ok: true, cancelled: true }));
await T.ui('take-back');
c = await until('taken back: the text is in the box again, no drawer', (c) => c.text === 'and then this' && c.qSent === '');
await T.ui('composer-text', '');
// A typed /autocompact the server holds for the turn's end (F73): its drawer, not taken back.
await T.ui('stub', 'send', JSON.stringify({ ok: true, command: 'autocompact', from: 'turn-end', text: '/autocompact 600k', autocompact: 600000 }));
await T.ui('composer-text', '/autocompact 600k');
await T.ui('composer-send');
c = await until('held: "Held · until this turn ends", the box empty', (c) => c.heldCmd === '/autocompact 600k' && c.text === '' && c.qSent === '');
t.check('the model menu\'s Auto-compact row holds 600k from the turn\'s end', c?.acPending === '600k', c?.acPending);
await T.snap(A, 'held-command');
// Refused: the words back in the box, the alert line in the web's words.
await T.ui('stub', 'send', JSON.stringify({ ok: false, error: 'The chat is not running.' }));
await T.ui('composer-text', 'this will not go');
await T.ui('composer-send');
c = await until('refused: given back, "The message did not go: …" with Retry', (c) => c.text === 'this will not go' && c.alert?.retry === 'send');
t.check('its words', c?.alert?.text === 'The message did not go: The chat is not running', c?.alert);
await T.ui('alert-dismiss');
await T.ui('composer-text', '');

// ─── Stop ───
await T.ui('composer-stop');
c = await C();
t.check('Stop: one click arms it ("Sure?")', c.stopArmed === true, c);
await T.snap(A, 'stop-armed');
await t.sleep(3400);
c = await C();
t.check('it disarms by itself after 3 s', c.stopArmed === false && c.state === 'working', c);
await T.ui('composer-stop');
await T.ui('composer-stop');
await until('a second click interrupts: idle, Send again', (c) => c.state === 'idle' && c.send === 'Send' && !c.stop, 20000);

// ─── Needs input: held, then sent as one ───
await T.ui('composer-event', JSON.stringify({ type: 'state', state: 'needs-input' }));
await until('needs input: Queue, no Stop', (c) => c.state === 'needs-input' && c.send === 'Queue' && !c.stop);
await T.ui('composer-text', 'first line');
await T.ui('composer-send');
await T.ui('composer-text', 'second line');
await T.ui('composer-send');
c = await C();
t.check('held while it needs input (the dashed drawer), one per send', c.qHeldN === 2 && c.qHeld === 'first line\nsecond line', c);
await T.snap(A, 'queued-held');
await T.ui('stub', 'send', JSON.stringify({ ok: true, injected: false }));
await T.ui('composer-event', JSON.stringify({ type: 'state', state: 'working' }));
await until('no longer needing input: the held lines go out as one', (c) => c.qHeldN === 0);
await until('idle again', (c) => c.state === 'idle', 30000);

// ─── The slash list ───
await T.ui('composer-text', '/');
c = await C();
t.check('"/" lists /btw alone while the CLI has sent no commands (the server has an aside)', JSON.stringify(c.slash?.items) === '["/btw"]', c.slash);
await T.ui('composer-event', JSON.stringify({ type: 'init', slashCommands: [{ name: 'compact', description: 'Compact the conversation' }, 'clear', 'cost'] }));
await T.ui('composer-text', '/c');
c = await C();
t.check('"/c" lists the CLI\'s commands starting with it, the first selected', JSON.stringify(c.slash?.items) === '["/compact","/clear","/cost"]' && c.slash.sel === 0, c.slash);
await T.snap(A, 'slash');
await T.ui('composer-focus');
await T.key('Down');
c = await C();
t.check('↓ moves the selection', c.slash?.sel === 1, c.slash);
await T.key('Return');
c = await C();
t.check('Enter puts "/clear " in the box, closes the list, sends nothing', c.text === '/clear ' && c.slash === null && c.state === 'idle', c);
await T.ui('composer-text', '/co');
await T.key('Escape');
await t.sleep(400);
c = await C();
t.check('Esc closes it and keeps the text', c.slash === null && c.text === '/co', c);
await T.key('s');
c = await C();
t.check('the next edit opens it again', JSON.stringify(c.slash?.items) === '["/cost"]', c.slash);
await T.ui('composer-text', '');

// ─── The mode menu ───
await T.ui('composer-menu', 'mode');
let m = await T.until('the mode menu opens over the pill', (s) => s.shellMenu && s.composer?.menu?.which === 'mode');
c = m?.composer || {};
const titles = (c.modeMenu || []).filter((r) => r.title).map((r) => r.title);
t.check('six modes and "Use as default for new chats"', JSON.stringify(titles) === JSON.stringify(['Manual', 'Accept edits', 'Plan', 'Auto', "Don't ask", 'Bypass checks', 'Use as default for new chats']), titles);
const manual = (c.modeMenu || []).find((r) => r.title === 'Manual');
t.check('the mode in use is ticked', manual?.checked === true, manual);
const bypass = (c.modeMenu || []).find((r) => r.title === 'Bypass checks');
// (This server starts every chat able to switch to it: available, with its own words.)
t.check('Bypass checks: its words (and why, where it cannot be chosen)', !!bypass?.desc && (!bypass.off || bypass.desc !== 'Claude never pauses, even for unsafe actions'), bypass);
await T.snap(A, 'mode-menu');
await pick('Plan');
c = await until('Plan, shown at once, the menu closed', (c) => c.modeKey === 'plan' && c.menu === null);
t.check('the pill says Plan', c?.mode === 'Plan', c);
await t.sleep(1500);
c = await C();
t.check('the server took it (the pill stays)', c.modeKey === 'plan' && c.alert === null, c);
await T.ui('composer-menu', 'mode');
await T.until('the mode menu again', (s) => s.shellMenu);
await pick('Use as default for new chats');
c = await until('"Use as default" keeps the menu open, ticked once the server has it', (c) => (c.modeMenu || []).find((r) => r.title === 'Use as default for new chats')?.checked === true, 8000);
t.check('…and the menu stays open', !!(await menu()), await menu());
await T.key('Escape');
await t.sleep(400);
await T.until('Esc closes it', (s) => !s.shellMenu);
await T.ui('composer-menu', 'mode');
await T.until('the mode menu again', (s) => s.shellMenu);
await pick('Manual');
await until('back in Manual', (c) => c.modeKey === 'default');

// ─── The model menu ───
await T.ui('composer-menu', 'model');
m = await T.until('the model menu opens', (s) => s.shellMenu && s.composer?.menu?.which === 'model');
c = m?.composer || {};
const mtitles = (c.modelMenu || []).filter((r) => r.title).map((r) => r.title);
t.check('the models, then Effort and Auto-compact', mtitles.includes('Effort') && mtitles.includes('Auto-compact') && mtitles.length >= 5, mtitles);
await T.snap(A, 'model-menu');
await T.key('Escape');
await t.sleep(400);
await T.until('closed', (s) => !s.shellMenu);
await T.ui('composer-menu', 'model', 'effort');
m = await T.until('the effort submenu', (s) => s.shellMenu && s.composer?.menu?.sub === 'effort');
t.check('its levels', (m?.shellMenu?.items || []).length >= 3, m?.shellMenu);
await T.snap(A, 'model-effort');
t.check('in place: the way back first, named for the menu', (m?.shellMenu?.items || [])[0]?.label === 'Model' && m?.shellMenu?.title === 'Effort', m?.shellMenu);
await pick('Model');
await T.until('the way back: the model menu again, on Effort', (s) => s.shellMenu?.title === 'Model' && !s.composer?.menu?.sub && s.shellMenu?.hi === 'effort');
await T.key('Escape');
await t.sleep(400);
await T.ui('composer-menu', 'model', 'compact');
m = await T.until('the auto-compact submenu', (s) => s.shellMenu && s.composer?.menu?.sub === 'compact');
t.check('Auto and the sizes', (m?.shellMenu?.items || []).some((i) => i.label.startsWith('Auto')), m?.shellMenu);
await T.snap(A, 'model-compact');
await T.key('Escape');
await t.sleep(400);
await T.until('closed', (s) => !s.shellMenu);

// ─── Uploads and the alert line ───
const dir = mkdtempSync(join(tmpdir(), 'crundi-v2-composer-'));
const big = join(dir, 'notes.txt'), big2 = join(dir, 'stalls.csv'), bad = join(dir, 'bad.txt');
writeFileSync(big, 'x'.repeat(300 * 1024));
writeFileSync(big2, 'y'.repeat(300 * 1024));
writeFileSync(bad, 'z'.repeat(20 * 1024));
await T.ui('pick-next', big);
await T.ui('attach-button');
await T.ui('pick-next', big2);
await T.ui('attach-button');
c = await until('two uploads at once: a row each, by name, with its share', (c) => (c.uploads || []).length === 2 && c.uploads.every((u) => /%|saving/.test(u.label)), 8000);
t.check('in the order picked', c && c.uploads[0].name === 'notes.txt' && c.uploads[1].name === 'stalls.csv', c?.uploads);
await T.snap(A, 'uploads');
c = await until('both done: their paths in the box, the rows gone', (c) => !(c.uploads || []).length && /crundi_attachments\/.*notes\.txt/.test(c.text) && /stalls\.csv/.test(c.text), 25000);
await T.ui('composer-text', '');
await T.ui('pick-next', bad);
await T.ui('attach-button');
c = await until('a failed upload: the server\'s words on the alert line, with Retry', (c) => c.alert && c.alert.retry === 'upload', 15000);
t.check('in the web\'s words (uploadError: a 5xx is the server\'s problem)', c?.alert?.text === 'Could not upload bad.txt: the server had a problem (500). Try again', c?.alert);
t.check('the file is kept for Retry while the line shows', !!c?.upHeld, c);
await T.snap(A, 'upload-alert');
await T.ui('alert-retry');
c = await until('Retry tries again (and fails again here)', (c) => c.alert && c.alert.retry === 'upload', 15000);
await T.ui('alert-dismiss');
c = await until('dismissed: no line, the bytes let go', (c) => c.alert === null && !c.upHeld);
await T.ui('composer-text', 'see ');
const png = join(dir, 'pic.png');
writeFileSync(png, Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex'));
await T.ui('paste-image', png);
c = await until('a pasted picture uploads as image.png, its path after the text', (c) => /^see \S*crundi_attachments\/\S*image\S*\.png $/.test(c.text), 20000);
await T.ui('composer-text', 'look at');
await T.ui('drop-files', big);
c = await until('a file dropped from this machine: its own path goes in', (c) => c.text === `look at ${big} `);
t.check('and a toast says "File added"', (await T.state()).toast === 'File added', (await T.state()).toast);
await T.ui('composer-text', 'and');
await T.ui('composer-ref-drop', '[File Path: /p/src/a.rs]');
c = await until('a reference dragged from another panel: in at the caret', (c) => c.text === 'and [File Path: /p/src/a.rs] ');
await T.ui('composer-text', '');

// ─── Send later ───
await T.ui('later-open');
m = await T.until('Send later\'s menu from the chevron', (s) => s.shellMenu && s.composer?.later?.menuOpen);
let lm = m?.composer?.later?.menu || [];
t.check('its six times, in the web\'s order', JSON.stringify(lm.map((r) => r.title)) === JSON.stringify(['In 1 hour', 'Tonight', 'Tomorrow morning', 'Pick a date and time\u2026', 'When this turn ends', 'When the usage limit resets']), lm.map((r) => r.title));
t.check('an empty field: each unavailable, saying "Write a message first"', lm.every((r) => r.off && r.desc === 'Write a message first'), lm);
await T.snap(A, 'later-empty');
await T.key('Escape');
await t.sleep(400);
await T.until('closed', (s) => !s.shellMenu);
await T.ui('composer-text', 'Later: run the tests');
await T.ui('later-open');
m = await T.until('the menu again', (s) => s.shellMenu && s.composer?.later?.menuOpen);
lm = m?.composer?.later?.menu || [];
const warm = lm.find((r) => r.title === 'When the usage limit resets');
t.check('without the limit warmer: the usage limit row says why', warm?.off === true && /limit warmer/.test(warm.desc || ''), warm);
t.check('In 1 hour shows its time', /^\d\d:\d\d$/.test(lm[0]?.value || ''), lm[0]);
await T.snap(A, 'later-menu');
await pick('In 1 hour');
c = await until('scheduled: a row under the composer, the field empty', (c) => c.later?.rows?.length === 1 && c.text === '', 8000);
t.check('the row: its text and when', c?.later?.rows?.[0]?.text === 'Later: run the tests' && !!c.later.rows[0].when, c?.later);
await T.snap(A, 'scheduled-rows');
await T.ui('composer-text', 'my own draft');
await T.ui('later-edit', '0');
c = await until('Edit: the text in the field, the draft kept aside', (c) => c.text === 'Later: run the tests' && c.later?.editing?.draft === 'my own draft');
await T.ui('composer-text', 'Later: run the tests twice');
await T.ui('later-open');
m = await T.until('the menu while editing', (s) => s.shellMenu && s.composer?.later?.menuOpen);
t.check('it says it replaces the one being edited', (m?.composer?.later?.menu || []).length > 0, m?.composer?.later);
await pick('In 1 hour');
c = await until('scheduled again: still one row, the new text, the draft back', (c) => c.later?.rows?.length === 1 && c.later.rows[0].text === 'Later: run the tests twice' && c.text === 'my own draft' && !c.later.editing, 8000);
await T.ui('later-edit', '0');
await until('editing it again', (c) => !!c.later?.editing);
const before = ((await T.ui('log-texts'))?.texts || []).filter((x) => x === 'Later: run the tests twice').length;
await T.ui('composer-send');
c = await until('sent now instead: the scheduled one goes (never sent twice)', (c) => (c.later?.rows || []).length === 0 && !c.later.editing, 10000);
await until('idle after it', (c) => c.state === 'idle', 30000);
const after = ((await T.ui('log-texts'))?.texts || []).filter((x) => x === 'Later: run the tests twice').length;
t.check('it went once', after - before <= 1, { before, after });
await T.ui('composer-text', 'my own draft');
for (const n of [1, 2, 3, 4]) {
  await T.ui('composer-text', `Later number ${n}`);
  await T.ui('later-open');
  await T.until('the menu', (s) => s.shellMenu);
  await pick('Tomorrow morning');
  await until(`row ${n}`, (c) => (c.later?.rows?.length || 0) >= Math.min(n, 3) && c.text === '', 8000);
}
c = await until('four scheduled: three rows and "and 1 more"', (c) => c.later?.rows?.length === 3 && c.later.more === 1, 8000);
await T.ui('later-list');
c = await until('the project\'s list: every one, the first "next"', (c) => Array.isArray(c.later?.list) && c.later.list.length === 4, 8000);
t.check('the first is next', /^next · /.test(c?.later?.list?.[0]?.sub || ''), c?.later?.list);
await T.snap(A, 'scheduled-list');
await T.key('Escape');
await until('Esc closes the list', (c) => c.later?.list === null, 5000);
for (let i = 0; i < 4; i++) { await T.ui('later-cancel', '0'); await t.sleep(300); }
c = await until('each cancelled: no rows', (c) => (c.later?.rows || []).length === 0, 10000);
await T.ui('composer-text', 'Picked later');
await T.ui('later-pick');
await until('the picker opens', (c) => c.later?.pickOpen === true, 5000);
await T.key('Escape');
await until('Esc closes it, nothing scheduled', (c) => c.later?.pickOpen === false && (c.later.rows || []).length === 0 && c.text === 'Picked later', 5000);
await T.ui('later-pick');
await t.sleep(600);
await T.snap(A, 'later-pick');
t.check('the picker has Schedule', await press('Schedule'));
c = await until('picked: a row, the field empty', (c) => c.later?.rows?.length === 1 && c.text === '', 8000);
await T.ui('later-cancel', '0');
await until('cancelled', (c) => (c.later?.rows || []).length === 0, 8000);

// ─── Secrets for this chat (2.12: the head's lock opens it) ───
let s4 = await T.state();
t.check('the server can pre-authorise: the lock counts 0', s4.secretsCap === true && s4.secretsCount === 0, { cap: s4.secretsCap, n: s4.secretsCount });
await T.ui('sec-open');
s4 = await T.until('the dialog opens for this chat and loads the secrets', (s) => s.secretsDialog && !s.secretsDialog.loading && s.secretsDialog.chat === s.chat);
t.check('the key in its open look while it is up', (await T.state()).headProps?.['live:' + s4.secretsDialog.chat]?.secretsOpen === true);
t.check('nothing pre-authorised yet, the form put away', s4 && s4.secretsDialog.grants.length === 0 && s4.secretsDialog.form === false, s4?.secretsDialog);
await T.snap(A, 'secrets');
await T.ui('sec-form');
s4 = await T.until('"Pre-authorise a secret" opens the form in place', (s) => s.secretsDialog?.form === true);
await T.ui('sec-grant');
s4 = await T.state();
t.check('Pre-authorise with nothing ticked says so', s4.secretsDialog?.err === 'Choose at least one secret.', s4.secretsDialog);
await T.snap(A, 'secrets-form');
await T.ui('sec-form', 'off');
s4 = await T.until('Cancel puts the form away, its words gone', (s) => s.secretsDialog?.form === false && s.secretsDialog?.err === '');
await T.key('Escape');
await t.sleep(400);
await T.until('Esc closes it', (s) => s.secretsDialog === null);
t.check('…the key back to its own look', (await T.state()).headProps?.['live:' + s4.secretsDialog.chat]?.secretsOpen === false);
await T.ui('sec-open');
await T.until('the key opens it again', (s) => !!s.secretsDialog);
await t.sleep(400);
await T.ui('sec-open');
await T.until('…and pressed again, closes it', (s) => s.secretsDialog === null);

// ─── "Send to chat" (the browser drawer's BD11): into the seen chat's box, what is typed kept ───
await T.ui('composer-text', 'Look at');
let sent = await T.ui('send-to-chat', 'the stall list on the page');
c = await until('the drawer\'s words after what was typed', (c) => c.text === 'Look at the stall list on the page ', 5000);
t.check('…and it said a chat took it', sent?.took === true, sent);
await T.ui('tab', 'files');
await t.sleep(400);
sent = await T.ui('send-to-chat', 'more words');
t.check('no chat on show: none took it (the drawer copies)', sent?.took === false, sent);
await T.ui('tab', 'workbench');
await t.sleep(600);
await T.ui('composer-text', '');

// ─── Saved drafts: across the pane's rebuild ───
await T.ui('composer-text', 'a draft that survives');
await t.sleep(800);
let s3 = await T.state();
const saved = JSON.stringify(s3.composer?.savedDrafts || {});
t.check('the draft is saved', saved.includes('a draft that survives'), saved);
const cfg = readdirSync(T.configDir).filter((f) => f.endsWith('.json')).map((f) => readFileSync(join(T.configDir, f), 'utf8')).join('');
t.check('in the client\'s settings on disk', cfg.includes('a draft that survives'));
const other = await T.api.http('POST', '/api/projects', { alias: 'other', name: 'Other', path: `${T.projDir}-other`, create: true });
t.check('a second project', other.status < 300, other.body);
await T.ui('select-project', 'other');
await T.until('the other project open (the chat pane gone)', (s) => s.project === 'other' && !s.composer);
await T.ui('select-project', 'demo');
await until('back: the chat\'s pane is made again and takes its draft back', (c) => c.text === 'a draft that survives', 20000);
await T.ui('composer-text', '');

// ─── 345 and 299 wide: the folds, and every part still works ───
const chat = (await T.state()).chat;
// A chat's text size is kept, as a terminal's (the web's applyCellFont: crundi_term_font in terminals.json).
{
  const kept = () => { try { return JSON.parse(readFileSync(join(T.configDir, 'terminals.json'), 'utf8')).crundi_term_font?.[chat]; } catch { return undefined; } };
  const keptBe = async (px) => { for (let i = 0; i < 30 && kept() !== px; i++) await t.sleep(100); return kept(); };
  await T.ui('pane-size', `live:${chat}`);
  await T.until('Aa: the chat\'s text size, 13 px', (s) => s.shellMenu?.items?.some((i) => i.label.startsWith('A+')), 4000);
  await pick('A+');
  t.check('…A+: 14 px, kept for the chat', (await keptBe(14)) === 14, kept());
  await pick('Reset to 13 px');
  t.check('…Reset: 13 px again', (await keptBe(13)) === 13, kept());
  await T.key('Escape');
}
async function lay(width) {
  const gw = (await T.state()).grid?.w || 1100;
  const a = (100 * width) / (gw - 7);
  await T.ui('wb-layout', JSON.stringify({ root: { t: 'split', _id: 1, dir: 'row', sizes: [a, 100 - a], kids: [{ t: 'leaf', _id: 2, key: `live:${chat}` }, { t: 'leaf', _id: 3, key: null }] }, next_id: 4 }));
  await t.sleep(900);
}
// (The PC's panes stop at 340, core/src/mosaic.rs MIN_W: 299 is the phone's. At 345 the bar is
// already in its narrowest fold, the one 299 shows: the mode pill's icon alone, keys and meter folded.)
for (const wpx of [345, 340]) {
  await lay(wpx);
  c = await until(`the panel ${wpx} wide`, (c) => Math.abs(c.width - wpx) < 24, 8000);
  if (!c) console.log('composer width:', (await C()).width, 'grid:', JSON.stringify((await T.state()).grid));
  t.check(`${wpx}: the send key and the meter folded`, c?.folds?.keys === true && c.folds.meter === true, c && { w: c.width, bar: c.bar, folds: c.folds });
  t.check(`${wpx}: the mode pill shows its icon alone (the bar ≤ 326)`, c && c.bar <= 326, c && c.bar);
  await T.snap(A, `narrow-${wpx}`);
  await T.ui('composer-text', '/b');
  c = await C();
  t.check(`${wpx}: the slash list`, JSON.stringify(c.slash?.items) === '["/btw"]', c.slash);
  await T.ui('composer-text', `At ${wpx}: later`);
  await T.ui('later-open');
  await T.until(`${wpx}: Send later's menu`, (s) => s.shellMenu);
  await pick('Tomorrow morning');
  c = await until(`${wpx}: its row`, (c) => c.later?.rows?.length === 1 && c.text === '', 8000);
  await T.snap(A, `narrow-${wpx}-later`);
  await T.ui('later-cancel', '0');
  await until(`${wpx}: cancelled`, (c) => (c.later?.rows || []).length === 0, 8000);
  await T.ui('composer-menu', 'mode');
  await T.until(`${wpx}: the mode menu`, (s) => s.shellMenu);
  await pick('Accept edits');
  await until(`${wpx}: Accept edits`, (c) => c.modeKey === 'acceptEdits');
  await T.ui('composer-menu', 'mode');
  await T.until(`${wpx}: the mode menu`, (s) => s.shellMenu);
  await pick('Manual');
  await until(`${wpx}: Manual`, (c) => c.modeKey === 'default');
  await T.ui('pick-next', big);
  await T.ui('attach-button');
  c = await until(`${wpx}: an upload's row`, (c) => (c.uploads || []).length === 1, 8000);
  await until(`${wpx}: uploaded`, (c) => !(c.uploads || []).length && /notes\.txt/.test(c.text), 20000);
  await T.ui('composer-text', `Reply with a single word: ${wpx}`);
  await T.ui('composer-send');
  await until(`${wpx}: sent`, (c) => c.state === 'working' && c.text === '');
  await T.ui('composer-text', 'queued at this width');
  await T.ui('composer-send');
  await until(`${wpx}: queued`, (c) => c.qSent === 'queued at this width' || c.qHeldN > 0 || c.state === 'idle', 8000);
  await until(`${wpx}: idle`, (c) => c.state === 'idle', 30000);
  await T.ui('composer-text', '');
}
await T.ui('wb-layout', JSON.stringify({ root: { t: 'leaf', _id: 1, key: `live:${chat}` }, next_id: 2 }));
await until('wide again', (c) => c.width > 600, 8000);

// ─── Settings › New chats ───
await T.ui('tab', 'settings');
await T.ui('settings-open', 'chats');
c = await until('New chats loads what new chats start with', (c) => c.newChats?.got === 'ok', 10000);
t.check('the mode "Use as default" saved', c?.newChats?.mode === 'plan', c?.newChats);
await T.snap(A, 'settings-chats');
await T.ui('tab', 'workbench');

// ─── Exited ───
const pids = execFileSync('pgrep', ['-f', 'claude-stub.mjs']).toString().trim().split('\n').filter(Boolean);
let killed = 0;
for (const p of pids) {
  try { if (readFileSync(`/proc/${p}/environ`, 'utf8').split('\0').includes(`CRUNDI_CHAT_ID=${chat}`)) { process.kill(Number(p)); killed++; } } catch { /* gone */ }
}
t.check('the chat\'s Claude process stopped', killed > 0, { pids, chat });
c = await until('exited: "Session ended", the box disabled', (c) => c.state === 'exited' && c.placeholder === 'Session ended' && c.disabled && !c.stop && c.send === 'Send', 20000);
await t.sleep(500);
await T.snap(A, 'exited');

execFileSync('rm', ['-rf', dir]);
await T.end();
