// Delivery 4b's pictures (docs/build/redesign-8-4b.md 22.2), the ones with a web
// twin: Notes, the mind map, Schedule, Media, Services, Docker, Homepool, Workers,
// Browsers, Info, Secrets, Settings and the Inbox.
import { col, tab, wide } from './shots-kit.mjs';
import { PASSPHRASE } from '../../../scripts/seed-tabs-try.mjs';
import { scenes as fronts } from './shots-answers-4b.mjs';

// ─── How to reach things ───
const chain = (...fns) => async (p) => { for (const f of fns) if (f) await f(p); };
const wait = (sel, ms) => (p) => p.wait(sel, ms);
const quiet = (ms) => (p) => p.quiet(ms);
const click = (sel, o) => (p) => p.click(sel, o);
const js = (code) => (p) => p.eval(code);
const key = (k, o) => (p) => p.key(k, o);
const type = (text) => (p) => p.type(text);
/** A real press on the first button on screen that says `text` (all of it, or a RegExp of it), inside `within`. */
const press = (text, within = 'body', o) => async (p) => {
  const says = text instanceof RegExp ? `${text}.test(t)` : `t === ${JSON.stringify(text)}`;
  await p.until(`(() => { document.querySelectorAll('[data-shot]').forEach((n) => n.removeAttribute('data-shot'));
    const n = [...document.querySelectorAll(${JSON.stringify(within)})].flatMap((w) => ['button,[role=button],[role=menuitem],[role=option],[role=radio],[role=switch],[role=combobox],[aria-haspopup],a', 'label'].flatMap((s) => [...w.querySelectorAll(s)])).find((b) => { if (!b.getClientRects().length) return false;
      return [b.textContent.replace(/\\s+/g, ' ').trim(), b.getAttribute('aria-label') || '', b.title || ''].some((t) => ${says}); });
    if (n) n.setAttribute('data-shot', '1'); return n; })()`);
  await p.click('[data-shot]', o);
};
/** The same on anything `find` (an expression) gives. */
const on = (find, o) => async (p) => {
  await p.until(`(() => { document.querySelectorAll('[data-shot]').forEach((n) => n.removeAttribute('data-shot')); const n = ${find}; if (n) n.setAttribute('data-shot', '1'); return n && n.getClientRects().length; })()`);
  await p.click('[data-shot]', o);
};
/** The pointer resting on anything `find` gives. */
const over = (find) => async (p) => {
  await p.until(`(() => { document.querySelectorAll('[data-shot]').forEach((n) => n.removeAttribute('data-shot')); const n = ${find}; if (n) n.setAttribute('data-shot', '1'); return n && n.getClientRects().length; })()`);
  await p.hover('[data-shot]');
};
/** The one of `sel` that says `text`, as an expression. */
const saying = (sel, text) => `[...document.querySelectorAll(${JSON.stringify(sel)})].find((n) => n.getClientRects().length && n.textContent.includes(${JSON.stringify(text)}))`;
/** What scrolls inside `sel` is put so that `text` is in view. */
const down = (sel, text) => js(`(() => { const n = [...document.querySelectorAll(${JSON.stringify(sel)})].find((x) => x.getClientRects().length && x.textContent.includes(${JSON.stringify(text)})); if (n) n.scrollIntoView({ block: 'center' }); })()`);
/** A key with Shift held, on what has the focus. */
const shift = (k) => chain(js(`(document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, shiftKey: true, bubbles: true, cancelable: true }))`), quiet(150));
const DLG = '.ds-dlg.is-open', MENU = '.ds-menu';

/** The page is scrolled so that the part called `title` is at its top. */
const to = (title) => chain(wait('.ds-sect__t'), js(`(() => { const n = [...document.querySelectorAll('.ds-sect__t')].find((x) => x.getClientRects().length && x.textContent.trim() === ${JSON.stringify(title)}); if (!n) throw new Error('no part ${title}'); n.scrollIntoView({ block: 'start' }); for (let b = n.parentElement; b; b = b.parentElement) if (b.scrollHeight > b.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(b).overflowY)) { if (b.scrollTop + b.clientHeight < b.scrollHeight - 1) b.scrollTop -= 14; break; } })()`), quiet(300));

/** What this delivery's seed adds to the lists every screen shows, so that only these scenes show it (shots-front.mjs). */
export const own = { projects: ['quay'], factories: /^f_quay_/ };
/** Behind this delivery's own front (shots-front-4b.mjs) every scene of it is this one. */
export const scenes = {
  '4b': { answers: {} },
  // Signed in as somebody who works here with you.
  '4b-collaborator': { answers: { '/api/state': (d) => ({ ...d, role: 'collaborator' }) } },
};

// ─── Settings ───
const sets = (scene, page, how, o) => [chain(tab('settings'), wait('[data-st-page]'), page ? click(`[data-st-page="${page}"]`) : null, page ? quiet(900) : null, how), { layout: null, scene, ...o }];
const SET = '.tab-panel.active', setting = (label, o) => on(saying('.ds-set', label), o);

const settings = [
  ['settings-server', ...sets('4b-plain', 'server', null, { small: true })],
  // At 700 wide: the list alone, then a page over it with its way back.
  ['settings-narrow', ...sets('4b-plain', '')],
  ['settings-narrow-page', ...sets('4b-plain', 'pin')],
  ['settings-update', ...sets('4b-update', 'server')],
  ['settings-updating', ...sets('4b-updating', 'server')],
  ['settings-update-failed', ...sets('4b-update-failed', 'server')],
  ['settings-config', ...sets('4b-plain', 'config')],
  ['settings-backup', ...sets('4b-plain', 'backup')],
  ['settings-backup-stored', ...sets('4b-plain', 'backup', chain(on(`[...document.querySelectorAll('.ds-page .ds-btn')].find((b) => b.textContent.trim() === 'Show')`), quiet(500), to('Schedule')))],
  ['settings-backup-running', ...sets('4b-backup-running', 'backup')],
  ['settings-backup-due', ...sets('4b-backup-due', 'backup')],
  ['settings-backup-new', ...sets('4b-backup-new', 'backup')],
  ['settings-chats-page', ...sets('4b-plain', 'chats')],
  ['settings-prompt', ...sets('4b-plain', 'prompt')],
  ['settings-skills', ...sets('4b-plain', 'skills')],
  ['settings-skill', ...sets('4b-plain', 'skills', chain(setting('release-notes'), quiet(600)))],
  ['settings-skill-file', ...sets('4b-plain', 'skills', chain(setting('release-notes'), quiet(600), setting('SKILL.md'), quiet(600)))],
  ['settings-general', ...sets('4b-plain', 'general')],
  ['settings-voice', ...sets('4b-plain', 'voice')],
  ['settings-voice-voices', ...sets('4b-plain', 'voice', chain(setting('Voice'), quiet(700)))],
  ['settings-voice-may', ...sets('4b-plain', 'voice', to('What Cru may do'))],
  ['settings-voice-spending', ...sets('4b-plain', 'voice', to('Spending limits'))],
  ['settings-voice-tickers', ...sets('4b-plain', 'voice', to('Tickers and triggers'))],
  ['settings-voice-no-tickers', ...sets('4b-no-wakeups', 'voice', to('Tickers and triggers'))],
  ['settings-voice-memory', ...sets('4b-plain', 'voice', to('Memory'))],
  ['settings-kid', ...sets('4b-plain', 'kid')],
  ['settings-kid-progress', ...sets('4b-plain', 'kid', to('Progress'))],
  ['settings-kid-games', ...sets('4b-plain', 'kid', to('Games'))],
  ['settings-kid-remembers', ...sets('4b-plain', 'kid', to('What kid Cru remembers'))],
  ['settings-kid-running', ...sets('4b-kid-on', 'kid')],
  // Phase 2 (next-2.md D; compare.md row 9): where the kid screen runs, said on the parent's card: this PC client,
  // another PC (its name), a browser, and a server that does not say (older, or started by an older client).
  ...['this-pc', 'other-pc', 'browser', 'unknown'].map((n) => [`settings-kid-${n}`, ...sets(`4b-kid-${n}`, 'kid')]),
  ...['other-pc', 'browser'].map((n) => [`kid-card-${n}`, chain(wait('.kid-card .kid-box')), { layout: undefined, scene: `4b-kid-${n}` }]),
  ['settings-kid-no-pin', ...sets('4b-no-pin', 'kid')],
  ['settings-notifications', ...sets('4b-plain', 'notifications')],
  ['settings-signin', ...sets('4b-plain', 'signin')],
  // The web halves of the PC's rows that had none (F55): Google's dialog from its row's menu, the new password too
  // short, Connect a phone.
  ['settings-oauth', ...sets('4b-plain', 'signin', chain(on(`${saying('.ds-set', 'Google')}.querySelector('[aria-haspopup],.ds-ib')`), wait(MENU), quiet(250), press('Edit', MENU), wait(DLG), quiet(600)))],
  ['settings-password', ...sets('4b-plain', 'signin', chain(press('Change', '.ds-page'), wait(DLG), quiet(300), type('too short'), quiet(500)))],
  ['settings-pairing', ...sets('4b-plain', 'phone', chain(press('Connect', '.ds-page'), wait(DLG), quiet(1200)))],
  ['settings-pin-none', ...sets('4b-no-pin', 'pin')],
  ['settings-pin-setting', ...sets('4b-no-pin', 'pin', chain(press('Set', '.ds-page'), wait(DLG), quiet(300)))],
  ['settings-pin-set', ...sets('4b-plain', 'pin')],
  ['settings-pin-change', ...sets('4b-plain', 'pin', chain(press('Change', '.ds-page'), wait(DLG), quiet(300)))],
  ['settings-pin-lock-menu', ...sets('4b-plain', 'pin', chain(press('Lock now', '.ds-page'), wait(MENU), quiet(300)))],
  ['settings-pin-locked', ...sets('4b-locked', 'pin')],
  ['settings-pin-locked-full', ...sets('4b-locked-full', 'pin')],
  ['settings-pin-auto', ...sets('4b-auto-lock', 'pin', null, { small: true })],
  ['settings-pin-kid-on', ...sets('4b-kid-on', 'pin')],
  ['settings-sessions', ...sets('4b-plain', 'sessions')],
  ['settings-phone', ...sets('4b-plain', 'phone')],
  ['settings-device', ...sets('4b-plain', 'device')],
  ['settings-device-app', ...sets('4b-device-app', 'device')],
  ['settings-leave', ...sets('4b-plain', 'config', chain(click('.ds-page input'), type('/berths'), click('[data-st-page="pin"]'), wait(DLG), quiet(300)))],
];

// ─── Notes ───
const HARBOUR = { layout: null, scene: '4b-plain' }, QUAY = { ...HARBOUR, project: 'quay' }, ATLAS = { ...HARBOUR, project: 'atlas' };
const notes = (how, o) => [chain(tab('notes'), wait('.nt-side'), quiet(700), how), { ...HARBOUR, ...o }];
const page = (title) => chain(on(saying('.nt-pages .ds-lrow', title)), wait('.nt-block'), quiet(600));
/** The caret is put at the end of the block that says `text`, by a press on it. */
const caret = (text) => chain(js(`(() => { const t = [...document.querySelectorAll('.nt-block [contenteditable]')].find((n) => n.textContent.includes(${JSON.stringify(text)})); t.scrollIntoView({ block: 'nearest' }); t.focus(); const g = getSelection(), r = document.createRange(); r.selectNodeContents(t); r.collapse(false); g.removeAllRanges(); g.addRange(r); })()`), quiet(200));
const BESIDE = col(['chat', 62], ['term', 38]), NOTE = { layout: wide('notes', 860, BESIDE), scene: '4b-plain' };
const notesPages = [
  ['notes', ...notes(page('Release plan'), { small: true })],
  ['notes-blocks', ...notes(page('Moorings'), QUAY)],
  ['notes-blocks-lower', ...notes(chain(page('Moorings'), down('.nt-block', 'Next look round')), QUAY)],
  ['notes-slash', ...notes(chain(page('Harbour fees'), caret('Up to 12'), key('Enter'), key('Enter'), type('/'), quiet(500)), QUAY)],
  ['notes-chosen', ...notes(chain(page('Moorings'), caret('Before the first frost'), shift('ArrowDown'), shift('ArrowDown'), shift('ArrowDown'), quiet(300)), QUAY)],
  ['notes-format', ...notes(chain(page('Moorings'), caret('Who lies'), js(`(() => { const t = document.activeElement, g = getSelection(), r = document.createRange(); r.selectNodeContents(t.querySelector('strong') || t); g.removeAllRanges(); g.addRange(r); document.dispatchEvent(new Event('selectionchange')); t.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); })()`), quiet(500)), QUAY)],
  ['notes-more', ...notes(chain(page('Moorings'), click('.nt-main [aria-label="More for this page"]'), wait(MENU), quiet(300)), QUAY)],
  // (F55) A page's row menu in the list, and a block's menu from its grip.
  ['notes-row-menu', ...notes(chain(page('Moorings'), on(`document.querySelector('.nt-side [aria-label="More for Moorings"]')`), wait(MENU), quiet(300)), QUAY)],
  ['notes-block-menu', ...notes(chain(page('Moorings'), on(`document.querySelectorAll('.nt-main .nt-grip[aria-label="Block menu"]')[1]`), wait(MENU), quiet(300)), QUAY)],
  ['notes-trash', ...notes(chain(click('.nt-foot .ds-lrow'), wait('.nt-trow'), quiet(300)), QUAY)],
  ['notes-empty', ...notes(null, ATLAS)],
  ['notes-nothing', ...notes(chain(click('.nt-side .ds-search input, .nt-side .ds-search__open'), type('barnacle'), quiet(300)), QUAY)],
  ['notes-not-saved', ...notes(chain(page('Harbour fees'), caret('Paid by the week'), type(' Half in January.'), wait('.nt-warn', 6000), quiet(300)), { ...QUAY, scene: '4b-notes-refused' })],
  ['notes-panel', chain(wait('.nt-pick'), quiet(500)), { ...NOTE }],
  ['notes-panel-page', chain(on(saying('.nt-pick .ds-lrow', 'Release plan')), wait('.nt-block'), quiet(500)), { ...NOTE }],
];

// ─── The mind map ───
const NODE = '.mm-idea[data-node]';
/** An idea chosen: a press on it types in it, and Esc leaves it chosen. */
const idea = (text) => chain(on(saying(NODE, text)), wait('.mm-edit'), key('Escape'), quiet(300));
/** Its details, by two presses. */
const details = (text) => chain(js(`(() => { const n = ${saying(NODE, text)}; n.click(); n.click(); })()`), wait('.mm-side'), quiet(700));
const map = (how, o) => [chain(tab('mindmap'), wait(NODE), quiet(900), how), { ...QUAY, scene: '4b-map', ...o }];
const mindmap = [
  ['mindmap', ...map(null, { small: true })],
  ['mindmap-both', ...map(null, { ...HARBOUR })],
  ['mindmap-chosen', ...map(idea('Lines'))],
  ['mindmap-typing', ...map(chain(idea('Lines'), key('Tab'), wait('.mm-draft'), type('Chafe guards'), quiet(300)))],
  ['mindmap-editing', ...map(chain(on(saying(NODE, 'Thimbles')), wait('.mm-edit'), quiet(300)))],
  ['mindmap-deleting', ...map(chain(idea('Lines'), key('Delete'), quiet(300)))],
  ['mindmap-details', ...map(details('Lines'))],
  ['mindmap-details-edit', ...map(chain(details('Lines'), press('Edit', '.mm-side'), quiet(400)))],
  ['mindmap-delete', ...map(chain(details('Lines'), press('Delete', '.mm-side'), wait(DLG), quiet(300)))],
  ['mindmap-move', ...map(chain(details('Thimbles'), press('Move', '.mm-side'), wait(DLG), quiet(400)))],
  ['mindmap-link', ...map(chain(details('Ask the harbour master'), press(/^Link/, '.mm-side'), wait(DLG), quiet(900)))],
  ['mindmap-link-locked', ...map(chain(details('Thimbles'), press(/^Link/, '.mm-side'), wait(DLG), quiet(900)))],
  ['mindmap-found', ...map(chain(click('#mindmap-panel .ds-search input, .tab-panel.active .ds-search input'), type('berth'), quiet(700)))],
  ['mindmap-projects', ...map(chain(click('.mm-filter'), wait(MENU), quiet(300)), HARBOUR)],
  ['mindmap-hidden', ...map(chain(click('.mm-filter'), wait(MENU), press('Harbour', MENU), quiet(400), key('Escape'), click('.mm-fin .ds-switch'), quiet(500)), HARBOUR)],
  ['mindmap-not-saved', ...map(chain(idea('Lines'), key('Tab'), wait('.mm-draft'), type('Chafe guards'), key('Enter'), quiet(700)), { scene: '4b-map-refused' })],
  ['mindmap-empty', chain(tab('mindmap'), quiet(900)), { ...HARBOUR, scene: '4b-map-empty' }],
  ['mindmap-could-not-load', chain(tab('mindmap'), quiet(900)), { ...HARBOUR, scene: '4b-map-gone' }],
  ['mindmap-help', ...map(chain(press('Mindmap shortcuts', '.mm'), wait(DLG), quiet(400)))],
  ['mindmap-panel-600', chain(wait(NODE), quiet(900)), { layout: wide('mindmap', 600, BESIDE), scene: '4b-plain' }],
  ['mindmap-panel-420', chain(wait(NODE), quiet(900)), { layout: wide('mindmap', 420, BESIDE), scene: '4b-plain' }],
];

// ─── The schedules ───
const sched = (how, o) => [chain(tab('schedule'), wait('.sch-view'), quiet(800), how), { ...QUAY, ...o }];
const row = (name) => chain(on(saying('.sch-item .ds-lrow', name)), wait('.sch-edit .ds-page__foot'), quiet(700));
const schedules = [
  ['schedule', ...sched(null, { small: true })],
  ['schedule-all', ...sched(chain(click('.sch-filter'), quiet(300), press('All projects', '.ds-menu'), quiet(700)))],
  ['schedule-menu', ...sched(chain(press('More for A boat calls ahead'), wait(MENU), quiet(300)))],
  ['schedule-week', ...sched(row('Look at the lines'))],
  ['schedule-once', ...sched(row('Order the salt'))],
  ['schedule-called', ...sched(row('A boat calls ahead'))],
  ['schedule-called-shown', ...sched(chain(row('A boat calls ahead'), js(`document.querySelectorAll('.sch-edit .ds-field__eye, .sch-edit [aria-label^="Show"]').forEach((b) => b.click())`), quiet(300)))],
  ['schedule-conditions', ...sched(chain(row('Look at the lines'), press('Add a condition', '.sch-edit'), wait(MENU), quiet(300)))],
  ['schedule-does', ...sched(chain(row('Look at the lines'), down('.sch-edit .ds-set', 'Off, it keeps'), quiet(300)))],
  ['schedule-new', ...sched(chain(press('Add', '.sch-bar'), wait('.sch-edit .ds-page__foot'), quiet(700)))],
  ['schedule-errors', ...sched(chain(press('Add', '.sch-bar'), wait('.sch-edit .ds-page__foot'), quiet(500), press('Save', '.sch-edit'), quiet(500)))],
  ['schedule-refused', ...sched(chain(row('Order the salt'), press('Save', '.sch-edit'), quiet(600)), { scene: '4b-schedule-refused' })],
  ['schedule-delete', ...sched(chain(press('More for Order the salt'), wait(MENU), press('Delete', '.ds-menu'), wait(DLG), quiet(300)))],
  ['schedule-empty', ...sched(null, { scene: '4b-no-schedules' })],
];

// ─── Media ───
const media = (how, o) => [chain(tab('media'), wait('.md-bar'), quiet(900), how), { ...QUAY, ...o }];
const tile = (name) => chain(on(`(${saying('.md-tile', name)} || document.createElement('i')).querySelector('.md-tile__pic')`), wait('.md-v'), quiet(900));
/** Files held over the tab (`dragenter`) or let go on it (`drop`). */
const files = (event, ...names) => js(`(() => { const d = new DataTransfer(); for (const n of ${JSON.stringify(names)}) d.items.add(new File(['a file of a picture'], n)); document.querySelector('.md-bar').dispatchEvent(new DragEvent('${event}', { bubbles: true, cancelable: true, dataTransfer: d })); })()`);
const pictures = [
  ['media', ...media(null, { small: true })],
  ['media-all', ...media(chain(press('All', '.md-scope'), quiet(900)))],
  ['media-menu', ...media(chain(press('More for north-pier.png'), wait(MENU), quiet(300)))],
  ['media-uploading', ...media(chain(files('drop', 'the-whole-summer.mov'), wait('.md-notice .ds-alert'), quiet(300), files('drop', 'wait-north.png', 'wait-south.png'), quiet(400)), { scene: '4b-uploads' })],
  ['media-dropping', ...media(chain(files('dragenter', 'north.png'), quiet(300)))],
  ['media-card', chain(tab('kanban'), wait('#kanban-panel [data-ktask]'), quiet(500), on(`${saying('#kanban-panel [data-ktask]', 'Double the winter lines')}.querySelector('[data-kclip]')`), wait('[data-kclip-add]'), quiet(300), click('[data-kclip-add]'), wait('#media-modal'), quiet(700)), { ...QUAY }],
  ['media-viewer', ...media(tile('north-pier.png'))],
  ['media-viewer-video', ...media(chain(tile('first-frost.webm'), quiet(600)))],
  ['media-viewer-pdf', ...media(chain(tile('berth-plan.pdf'), quiet(1200)))],
  ['media-viewer-sound', ...media(tile('fog-signal.wav'))],
  ['media-viewer-none', ...media(tile('keys-of-the-dock.zip'))],
  ['media-delete', ...media(chain(press('More for knots.png'), wait(MENU), press('Delete', '.ds-menu'), wait(DLG), quiet(300)))],
  ['media-empty', ...media(null, { ...ATLAS })],
];

// ─── Info ───
const info = (how, o) => [chain(tab('info'), wait('.inf-tile'), quiet(1200), how), { ...HARBOUR, ...o }];
const more = (name, what) => chain(press(`More for ${name}`), wait(MENU), press(what, '.ds-menu'), wait(DLG), quiet(400));
const machine = [
  ['info', ...info(null, { small: true })],
  ['info-people', ...info(to('Collaborators'))],
  ['info-merge', ...info(chain(to('Collaborators'), more('Sam in Harbour', 'Merge')))],
  ['info-merge-conflict', ...info(chain(to('Collaborators'), more('Ines in Harbour', 'Merge')))],
  ['info-invite', ...info(chain(to('Collaborators'), press(/^Invite/, '.inf-sec--people'), wait(DLG), quiet(300)))],
  ['info-passcode', ...info(chain(to('Collaborators'), press(/^Invite/, '.inf-sec--people'), wait(DLG), js(`(() => { const d = document.querySelector('.ds-dlg.is-open'), n = d.querySelector('[name=name]'); n.value = 'Ibrahim'; n.dispatchEvent(new Event('input', { bubbles: true })); const c = d.querySelector('input[type=checkbox]:not(:checked)'); if (c && !d.querySelector('input[type=checkbox]:checked')) c.click(); })()`), quiet(200), click('[data-ds-dlg=ok]'), quiet(1200)))],
  ['info-forwards', ...info(to('Forwards'))],
  ['info-log', ...info(chain(press('Open', '.inf-sec--log'), quiet(600)))],
];

// ─── Inbox ───
const inbox = (how, o) => [chain(js(`document.querySelector('#inbox-btn').click()`), wait('.ibx-cols'), quiet(900), how), { ...HARBOUR, ...o }];
const thread = (title) => chain(on(saying('.ds-cols__list .ds-lrow', title)), wait('.ibx-msg'), quiet(700));
const messages = [
  ['inbox', ...inbox(null)],
  ['inbox-conversation', ...inbox(thread('A service stopped'), { small: true })],
  ['inbox-chat', ...inbox(thread('Seed the try'))],
  ['inbox-chosen', ...inbox(chain(thread('Seed the try'), js(`(() => { const n = [...document.querySelectorAll('.ibx-msg p, .ibx-msg .cc-md, .ibx-msg')].find((x) => /five pages/.test(x.textContent) && !x.querySelector('p')); const g = getSelection(), r = document.createRange(); r.selectNodeContents(n); g.removeAllRanges(); g.addRange(r); })()`), quiet(200)))],
  ['inbox-copied', ...inbox(chain(thread('Seed the try'), on(`[...document.querySelectorAll('.ibx-msg [aria-label=Copy]')].pop()`)), { soon: true })],
  ['inbox-delete', ...inbox(chain(thread('Seed the try'), press('Delete', '.ibx-top'), wait(DLG), quiet(300)))],
  // At 700 wide: the list alone, then a conversation over it.
  ['inbox-narrow', ...inbox(null)],
  ['inbox-narrow-page', ...inbox(thread('Seed the try'))],
  ['inbox-empty', ...inbox(null, { scene: '4b-no-messages' })],
  ['inbox-could-not-load', ...inbox(null, { scene: '4b-inbox-gone' })],
];

// ─── Secrets ───
const secrets = (how, o) => [chain(tab('secrets'), wait('.sec-row, .ds-empty'), quiet(700), how), { ...HARBOUR, ...o }];
const secret = (label) => press(new RegExp(`^${label}`), '.sec-row');
const vault = [
  ['secrets-tab', ...secrets(null, { small: true })],
  ['secrets-unlock', ...secrets(chain(secret('Show the value of STRIPE_TEST_KEY'), wait(DLG), quiet(300)))],
  ['secrets-shown', ...secrets(chain(secret('Show the value of STRIPE_TEST_KEY'), wait(DLG), quiet(300), type(PASSPHRASE), key('Enter'), wait('.sec-row .ds-pre'), quiet(500)))],
  ['secrets-wrong', ...secrets(chain(secret('Show the value of STRIPE_TEST_KEY'), wait(DLG), quiet(300), type('not that one'), key('Enter'), quiet(1500)))],
  ['secrets-add', ...secrets(chain(press('Add', '#secrets-panel .ds-bar'), wait(DLG), quiet(300)))],
  ['secrets-edit', ...secrets(chain(secret('More for STRIPE_TEST_KEY'), wait(MENU), press('Edit', '.ds-menu'), wait(DLG), quiet(300)))],
  ['secrets-old-pin', ...secrets(chain(secret('Show the value of GRAFANA_WEBHOOK_SECRET'), wait(DLG), quiet(300)))],
  ['secrets-delete', ...secrets(chain(secret('More for DEPLOY_SSH_KEY'), wait(MENU), press('Delete', '.ds-menu'), wait(DLG), quiet(300)))],
  ['secrets-request', ...secrets(null, { scene: '4b-secret-asked' })],
  // Phase 2 (next-2.md E; compare.md row 10): the request whose command is 20 lines, wide and narrow.
  ['secrets-request-long', ...secrets(null, { scene: '4b-secret-long', small: true })],
  ['secrets-request-elsewhere', chain(tab('kanban'), wait('.sec-dock'), quiet(700)), { ...HARBOUR, scene: '4b-secret-asked' }],
  ['secrets-empty', ...secrets(null, { scene: '4b-no-secrets' })],
];

// ─── Services ───
const services = (how, o) => [chain(tab('services'), wait('.sv-count, .ds-empty'), quiet(900), how), { ...HARBOUR, ...o }];
const service = (name) => chain(on(saying('.sv-row .sv-open', name)), wait('.sv-page'), quiet(700));
const reach = chain(js(`document.querySelector('.sv-reach').scrollIntoView({ block: 'center' })`), quiet(200));
const serving = [
  ['services', ...services(service('tides'), { small: true })],
  ['services-all', ...services(chain(service('api'), click('[data-a="scope"][data-v="all"]'), quiet(500)))],
  ['services-menu', ...services(chain(service('tides'), click('.sv-dbar [data-a="menu"]'), wait(MENU), quiet(300)))],
  ['services-crashed', ...services(service('mailer'))],
  ['services-log', ...services(chain(service('mailer'), js(`document.querySelector('.sv-page .ds-pre').scrollIntoView({ block: 'start' })`), quiet(300)))],
  ['services-address', ...services(chain(service('nightly-report'), reach, click('[data-a="expose"][data-v="subdomain"]'), wait(DLG), quiet(700)))],
  ['services-publish', ...services(chain(service('nightly-report'), reach, click('[data-a="expose"][data-v="subdomain"]'), wait(DLG), quiet(500), press(/^Public/, DLG), quiet(300), click('[data-ds-dlg=ok]'), quiet(700)))],
  ['services-port', ...services(chain(service('tides'), reach, click('[data-a="port"]'), wait(DLG), quiet(400)))],
  ['services-off', ...services(chain(service('tides'), reach, click('[data-a="expose"][data-v="off"]'), wait(DLG), quiet(400)))],
  ['services-delete', ...services(chain(service('tides'), click('.sv-dbar [data-a="menu"]'), wait(MENU), press('Delete…', MENU), wait(DLG), quiet(400)))],
  ['services-register', ...services(chain(click('.sv-bar [data-a="add"]'), wait(DLG), quiet(400)))],
  ['services-forward', ...services(chain(js(`document.querySelector('.sv-fwds').scrollIntoView({ block: 'center' })`), click('.sv-fwds [data-a="fwd-menu"].ds-ib'), wait(MENU), quiet(300)))],
  ['services-collaborator', ...services(service('api'), { scene: '4b-collaborator' })],
  ['services-collaborator-theirs', ...services(service('tides'), { scene: '4b-collaborator' })],
  ['services-asked-owner', ...services(chain(click('.sv-bar [data-a="add"]'), wait(DLG), quiet(300), type('buoys'), key('Tab'), type('node buoys.js'), quiet(200), click('[data-ds-dlg=ok]'), quiet(900)), { scene: '4b-asked-owner' })],
  ['services-empty', ...services(null, { scene: '4b-no-services' })],
];

// ─── Docker ───
const docker = (view, how, o) => [chain(tab('docker'), wait('.dk-seg, .ds-empty'), quiet(900), view && view !== 'containers' && click(`.dk-seg [data-v=${view}]`), view && wait(`.dk-v[data-v=${view}]`), quiet(900), how), { ...HARBOUR, ...o }];
const boxed = (name, page) => chain(on(saying('.dk-v[data-v=containers] .ds-lrow', name)), wait('.dk-ov .ds-kv'), quiet(700), page && click(`.dk-dseg [data-t=${page}]`), page && quiet(900));
const barMenu = chain(click('.dk-bar [aria-label=More]'), wait(MENU), quiet(300));
const engines = [
  ['docker', ...docker('containers', null, { small: true })],
  ['docker-menu', ...docker('containers', chain(click('.dk-v[data-v=containers] .dk-row__more'), wait(MENU), quiet(300)))],
  ['docker-hover', ...docker('containers', chain(over(saying('.dk-v[data-v=containers] .ds-lrow', 'atlas-web-1')), quiet(300)))],
  ['docker-cleans', ...docker('containers', barMenu)],
  ['docker-stop', ...docker('containers', chain(boxed('atlas-web-1'), press('Stop', '.dk-dacts'), wait(DLG), quiet(300)))],
  ['docker-remove', ...docker('containers', chain(boxed('atlas-web-1'), click('.dk-dbar [aria-label=More]'), wait(MENU), press('Remove…', MENU), wait(DLG), quiet(300)))],
  ['docker-stacks', ...docker('stacks')],
  ['docker-images', ...docker('images')],
  ['docker-pull', ...docker('images', chain(click('.dk-primary .ds-btn'), wait(DLG), quiet(300)))],
  ['docker-volumes', ...docker('volumes')],
  ['docker-networks', ...docker('networks')],
  ['docker-forwards', ...docker('forwards')],
  ['docker-forward-form', ...docker('forwards', chain(click('.dk-primary .ds-btn'), wait(DLG), quiet(700)))],
  ['docker-orphans', ...docker('forwards', chain(barMenu, press(/^Remove 1 orphaned/, MENU), wait(DLG), quiet(300)))],
  ['docker-system', ...docker('system', wait('.dk-disk .ds-set'))],
  ['docker-overview', ...docker('containers', boxed('atlas-web-1'))],
  ['docker-overview-stopped', ...docker('containers', boxed('nightly-backup'))],
  ['docker-logs', ...docker('containers', boxed('atlas-web-1', 'logs'))],
  ['docker-logs-found', ...docker('containers', chain(boxed('atlas-web-1', 'logs'), click('.dk-logbar input'), type('health'), quiet(600)))],
  ['docker-stats', ...docker('containers', chain(boxed('atlas-api-1', 'stats'), quiet(16_000)))],
  ['docker-shell', ...docker('containers', chain(boxed('atlas-web-1', 'shell'), quiet(1500)))],
  ['docker-inspect', ...docker('containers', boxed('atlas-web-1', 'inspect'))],
  ['docker-job', ...docker('images', chain(click('.dk-primary .ds-btn'), wait(DLG), quiet(300), type('nginx:alpine'), key('Enter'), wait('.dk-job'), quiet(1500)))],
  ['docker-not-reachable', ...docker(null, null, { scene: '4b-no-engine' })],
];

// ─── Homepool ───
const pool = (part, how, o) => [chain(tab('homepool'), wait('.hp-seg, .hp-tab .ds-empty'), quiet(900), part && click(`.hp-seg [data-tab=${part}]`), quiet(500), how), { ...HARBOUR, ...o }];
const add = (what) => chain(press('Add', '.hp-bar'), wait(MENU), press(new RegExp(`^${what}`), MENU));
const nodeMenu = (name) => chain(js(`(() => { const r = ${saying('.hp-row', name)}; r.scrollIntoView({ block: 'center' }); })()`), quiet(400), js(`${saying('.hp-row', name)}.querySelector('.hp-more').click()`), wait(MENU), quiet(300));
const access = (name) => chain(on(saying('.hp-key', name)), wait('.hp-khead, [data-a=key-edit]'), quiet(500));
const exits = [
  ['homepool', ...pool('networks', null, { small: true, scene: '4b-this-pc' })],
  ['homepool-web', ...pool('networks')],
  ['homepool-node-menu', ...pool('networks', nodeMenu('Pocket phone'))],
  ['homepool-add', ...pool('networks', chain(press('Add', '.hp-bar'), wait(MENU), quiet(300)))],
  ['homepool-this-pc-log', ...pool('networks', chain(click('[data-a=pc-more]'), wait(MENU), press(/^Show its activity/, MENU), quiet(500)), { scene: '4b-this-pc' })],
  ['homepool-not-shared', ...pool('networks', null, { scene: '4b-this-pc-not-shared' })],
  ['homepool-requests', ...pool(null, wait('.hp-req'), { scene: '4b-homepool-asked' })],
  ['homepool-change', ...pool(null, chain(wait('.hp-req'), press('Change…', '.hp-req'), wait('.hp-edit .ds-set'), quiet(500)), { scene: '4b-homepool-asked' })],
  ['homepool-refuse', ...pool(null, chain(wait('.hp-req'), press('Refuse', '.hp-req'), wait(DLG), quiet(300)), { scene: '4b-homepool-asked' })],
  ['homepool-keys', ...pool('access')],
  ['homepool-key', ...pool('access', access('tide-reader'))],
  ['homepool-key-chat', ...pool('access', access('Read the notices'))],
  ['homepool-form', ...pool('networks', chain(add('Access'), wait('.hp-edit .ds-set'), quiet(500)))],
  ['homepool-form-end', ...pool('access', chain(access('tide-reader'), click('[data-a=key-edit]'), wait('.hp-edit .ds-set'), quiet(400), js(`(() => { const f = document.querySelector('.hp-edit'); f.scrollTop = f.scrollHeight; })()`), quiet(300)))],
  ['homepool-form-errors', ...pool('networks', chain(add('Access'), wait('.hp-edit .ds-set'), quiet(400), click('.hp-save'), quiet(600)))],
  ['homepool-node', ...pool('networks', chain(add('A node'), wait(DLG), quiet(400)))],
  ['homepool-node-once', ...pool('networks', chain(add('A node'), wait(DLG), quiet(300), type('Kitchen box'), click('[data-ds-dlg=ok]'), wait('.hp-qr'), quiet(700)))],
  ['homepool-secret-once', ...pool('access', chain(js(`${saying('.hp-item', 'tide-reader')}.querySelector('.hp-more').click()`), wait(MENU), press(/^New secret/, MENU), wait(DLG), press('New secret', DLG), wait('.ds-dlg.is-open .ds-pre'), quiet(700)))],
  ['homepool-activity', ...pool('activity')],
  ['homepool-empty', ...pool('networks', null, { scene: '4b-no-homepool' })],
];

// ─── Workers ───
const pcs = (name, how, o) => [chain(tab('workers'), wait('.wk-pc, .wk-tab .ds-empty'), quiet(900), name && on(saying('.wk-pc', name)), name && wait('.wk-page'), quiet(900), how), { ...HARBOUR, ...o }];
const part = (sel) => chain(js(`document.querySelector('${sel}').scrollIntoView({ block: 'start' })`), quiet(400));
const copy = (folder) => `(${saying('.wk-cp', folder)})`;
const choose = (...folders) => chain(...folders.map((f) => js(`${copy(f)}.querySelector('.ds-check__input').click()`)), quiet(400));
const COPIES = '.wk-store';
const others = [
  ['workers', ...pcs('Studio PC', null, { small: true })],
  ['workers-storage', ...pcs('Studio PC', part(COPIES))],
  ['workers-copies', ...pcs('Studio PC', part('.wk-store .wk-grp'))],
  ['workers-copy-menu', ...pcs('Studio PC', chain(part('.wk-store .wk-grp'), js(`${copy('crundi@a3c4')}.querySelector('.wk-cp__more').click()`), wait(MENU), quiet(300)))],
  ['workers-chosen', ...pcs('Studio PC', chain(part('.wk-store .wk-grp'), choose('crundi@a1f3', 'crundi@a3c4', 'plain@copy-b1e2')))],
  ['workers-remove-chosen', ...pcs('Studio PC', chain(part('.wk-store .wk-grp'), choose('crundi@a1f3', 'crundi@a3c4', 'crundi@a4d5'), js(`document.querySelector('[data-a=remove-chosen]').click()`), wait(DLG), quiet(400)))],
  ['workers-remove-typed', ...pcs('Studio PC', chain(part('.wk-store .wk-grp'), js(`${copy('crundi@a3c4')}.querySelector('.wk-cp__more').click()`), wait(MENU), press(/^Remove…/, MENU), wait(DLG), quiet(400)))],
  ['workers-free', ...pcs('Studio PC', chain(part(COPIES), click('[data-a=free]'), wait(DLG), quiet(400)))],
  ['workers-caches', ...pcs('Studio PC', chain(part(COPIES), click('[data-a=caches-all]'), wait(DLG), quiet(400)))],
  ['workers-cleaning', ...pcs('Studio PC', part(COPIES), { scene: '4b-worker-cleaning' })],
  ['workers-cleaned', ...pcs('Studio PC', part(COPIES), { scene: '4b-worker-cleaned' })],
  ['workers-measuring', ...pcs('Studio PC', part(COPIES), { scene: '4b-worker-measuring' })],
  ['workers-partial', ...pcs('Studio PC', part(COPIES), { scene: '4b-worker-partial' })],
  ['workers-offline', ...pcs('Laptop')],
  ['workers-offline-storage', ...pcs('Laptop', part(COPIES))],
  ['workers-needs-update', ...pcs('Build box', part(COPIES))],
  ['workers-revoked', ...pcs('Old desktop')],
  ['workers-old-server', ...pcs('Studio PC', part(COPIES), { scene: '4b-old-workers' })],
  ['workers-add', ...pcs(null, chain(press('Add a PC'), quiet(900)))],
  ['workers-jobs', ...pcs('Studio PC', chain(part('.wk-jobs'), on(saying('.wk-job__r', 'cargo build')), quiet(900)))],
  ['workers-terminal', ...pcs('Studio PC', chain(js(`document.querySelector('[data-a=term]').click()`), wait('.wk-term'), quiet(1500)))],
  ['workers-history', ...pcs('Studio PC', chain(js(`document.querySelector('[data-a=history]').click()`), quiet(900), part('.wk-page [data-a=history]')))],
  ['workers-revoke', ...pcs('Studio PC', chain(js(`document.querySelector('[data-a=revoke]').click()`), wait(DLG), quiet(400)))],
  ['workers-empty', ...pcs(null, null, { scene: '4b-no-workers' })],
];

// ─── Browsers, and the drawer the PC app has ───
const browsers = (how, o) => [chain(tab('browsers'), wait('.br-bar'), quiet(900), how), { ...HARBOUR, ...o }];
const shoot = (i) => chain(js(`document.querySelectorAll('.br-card')[${i}].querySelector('.br-shot').click()`), quiet(700));
// Two tabs in the drawer, the second loaded; the first one through the server.
const TABS = { open: true, width: 560, side: 'right', projects: { harbour: { active: 't2', tabs: [
  { id: 't1', url: 'http://localhost:4310/tides', title: 'Tides, by the server', device: 0, custom: null, network: 'server' }, { id: 't2', url: 'https://tides.example.com/', title: 'Harbour tides', device: 0, custom: null, network: 'client' }] } } };
const drawer = (how, o) => [chain(wait('.brd-wv iframe'), quiet(1500), how), { ...HARBOUR, scene: '4b-drawer', store: { crundi_brd: JSON.stringify(TABS) }, ...o }];
const drawerMenu = (what) => chain(click('[data-brd=menu]'), wait(MENU), press(what, MENU), quiet(700));
const seen = [
  ['browsers', ...browsers(chain(shoot(0), shoot(1)), { small: true })],
  ['browsers-shots', ...browsers(chain(shoot(0), shoot(1), shoot(2)))],
  ['browsers-menu', ...browsers(chain(click('.br-card .ds-ib'), wait(MENU), quiet(300)))],
  ['browsers-go-to', ...browsers(chain(click('.br-card .ds-ib'), wait(MENU), press('Go to', MENU), wait(DLG), quiet(300)))],
  ['browsers-close', ...browsers(chain(click('.br-card .ds-ib'), wait(MENU), press('Close', MENU), wait(DLG), quiet(300)))],
  ['browsers-device', ...browsers(chain(click('.br-bar__dev'), wait(MENU), quiet(300)))],
  ['browsers-empty', ...browsers(null, { scene: '4b-no-browsers' })],
  ['drawer', ...drawer(null, { small: true })],
  ['drawer-device', ...drawer(chain(click('[data-brd=devmenu]'), wait(MENU), press(/^iPhone 16 Pro ?393/, MENU), quiet(900)))],
  ['drawer-network', ...drawer(chain(click('[data-brd=netmenu]'), wait(MENU), quiet(400)))],
  ['drawer-menu', ...drawer(chain(click('[data-brd=menu]'), wait(MENU), quiet(300)))],
  ['drawer-history', ...drawer(drawerMenu('History'))],
  ['drawer-passwords', ...drawer(drawerMenu('Passwords'))],
  ['drawer-homepool', ...drawer(chain(click('[data-brd=netmenu]'), wait(MENU), press(/^Homepool settings/, MENU), quiet(900)))],
  ['drawer-clear', ...drawer(chain(drawerMenu(/^Clear browsing data/), wait(DLG), quiet(300)))],
  ['drawer-annotate', ...drawer(chain(click('[data-brd=annotate]'), quiet(700)))],
  ['drawer-empty', chain(wait('#brd .ds-empty'), quiet(900)), { ...HARBOUR, scene: '4b-drawer', store: { crundi_brd: JSON.stringify({ open: true, width: 560, projects: {} }) } }],
];

export const states = [...settings, ...notesPages, ...mindmap, ...schedules, ...pictures, ...machine, ...messages, ...vault, ...serving, ...engines, ...exits, ...others, ...seen];
for (const [name, , o] of states) if (o.scene && !fronts[o.scene] && o.scene !== '4b') throw new Error(`${name}: no scene ${o.scene} in shots-answers-4b.mjs`);
