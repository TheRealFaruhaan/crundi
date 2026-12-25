// Delivery 1's pictures (docs/build/redesign-8.md 11.2), the ones with a web twin.
// How a row looks: web-shots.mjs. What the server holds: shots-seed.mjs.
import { CHAT, TERM, col, dialog, head, jump, picture, row, tab, toast, wide } from './shots-kit.mjs';

const iconDialog = async (p) => { await p.click('#shl-proj'); await p.click('.ds-menu.is-open [data-act="shl-icon"], .ds-menu.is-open [data-action="shl-icon"]'); };
const signIn = async (p, code) => { await p.click('#login-password'); await p.type('not the password'); await p.click('#login-code'); await p.type(code); await p.click('#login-submit'); };
const usage = (range) => async (p) => { await p.click('#shl-meters'); await p.wait('#usage-modal.visible'); await p.click(`#uc-ranges [data-range="${range}"]`); await p.quiet(1200); };
const picker = (kind, value) => async (p) => {
  await dialog(`CrundiDS.form({ title: 'Send later', okLabel: 'Schedule', fields: [{ name: 'at', label: 'When', kind: '${kind}', value: '${value}', required: true }] })`)(p);
  await p.click('.ds-dlg.is-open .ds-field--select'); await p.wait('.ds-pop--when');
};
const gallery = (id) => async (p) => { await p.eval(`document.getElementById('${id}').scrollIntoView({ block: 'start' })`); };

export const states = [
  // 1 · the gallery against /dev/style, section by section (the native gallery's sections have these ids)
  ...['colour', 'type', 'spacing', 'radii', 'elevation', 'motion', 'icons', 'components', 'shell', 'chat', 'sessions', 'cru', 'widgets', 'planning', 'page', 'reduced-motion']
    .map((id) => [`gallery-${id}`, gallery(id), { at: '/dev/style', bare: true }]),
  // 2 · the workbench
  ['workbench', null, { small: true }],
  // 3 · the top bar
  ['top-ahead', null, { small: true, layout: row('chat', 'term') }],
  ['top-stale', null, { small: true, layout: row('chat', 'term'), scene: 'stale' }],
  ['top-unavailable', null, { small: true, layout: row('chat', 'term'), scene: 'no-usage' }],
  ['top-telegram-off', (p) => p.wait('#tg-badge:not([hidden])'), { small: true, layout: row('chat', 'term'), scene: 'telegram-off' }],
  ['top-waiting', (p) => p.wait('#approvals-btn:not([hidden])'), { small: true, layout: row('chat', 'term'), scene: 'waiting' }],
  ['top-chips', (p) => p.wait('#wg-chips:not([hidden]) > *, #shl-chipfold:not([hidden])'), { small: true, layout: row('chat', 'term'), scene: 'chips' }],
  // 4 · the connection
  ['conn-reconnecting', async (p) => { await p.scene('down'); await p.wait('#reconn-line.is-busy'); }, { layout: row('chat', 'term') }],
  ['conn-back', async (p) => { await p.scene('down'); await p.wait('#reconn-line.is-busy'); await p.scene('base'); await p.wait('#reconn-line.is-back', 15000); }, { layout: row('chat', 'term'), soon: true, hold: 'start' }],
  ['conn-offline', async (p) => { await p.scene('down'); await p.offline(true); await p.wait('#reconn-line.is-off'); }, { layout: row('chat', 'term') }],
  // 5
  ['conn-popover', (p) => p.click('#conn-badge')],
  // 6, 7 · the rail
  ['rail', null, { layout: row('chat', 'term') }],
  ['rail-names', (p) => p.eval(`document.querySelector('#sidebar.shl-rail--wide') || document.querySelector('#shl-names').click()`), { small: true, store: { crundi_rail_names: '1' } }],
  // 8 · the project menu and the switcher
  ['project-menu-rail', (p) => p.click('#project-list [data-project="atlas"]', { button: 'right' })],
  ['project-switcher', (p) => p.click('#shl-proj')],
  // 9
  ['tabs-more', (p) => p.click('#shl-tabs-more'), { small: true }],
  // 10 · the jump list
  ['jump-empty', jump('')], ['jump-results', jump('an')], ['jump-none', jump('foo')],
  // 11 · a panel's menu, Text size, and what folds with its width
  ['panel-more', (p) => p.click(head(CHAT, '.ds-ph__fold'))],
  ['panel-textsize', (p) => p.click(head(TERM, '.shl-lh-font'))],
  ['panel-520', (p) => p.click(head('panel:git', '.ds-ph__fold')), { layout: wide('git', 500, col('chat', 'term')) }],
  ['panel-360', (p) => p.click(head(TERM, '.ds-ph__fold')), { layout: wide('term', 345, 'chat') }],
  ['chat-439', (p) => p.click(head(CHAT, '.ds-ph__fold')), { layout: wide('chat', 425, 'term') }],
  // 12 · a header's own states
  ['panel-sure', (p) => p.click(head(TERM, '.term-close'))],
  ['panel-rename', (p) => p.click(head(CHAT, '.ds-ph__title'))],
  ['panel-pinned', (p) => p.click(head(TERM, '.pane-pin'))],
  ['panel-focused', (p) => p.click(`.term-cell[data-cellkey="${TERM}"] .xterm`)],
  // 13 · full screen
  ['full-chat', (p) => p.click(head(CHAT, '.term-full')), { layout: row('chat', 'term') }],
  ['full-terminal', (p) => p.click(head(TERM, '.term-full'))],
  // 14 · nothing there yet
  ['empty-pane', null, { layout: row(['chat', 60], [col('term', null), 40]) }],
  // (With projects but none chosen the web leaves the Workbench for Info, with the server's tabs only.)
  ['no-project', null, { scene: 'nothing-open', noProject: true }],
  ['launcher', (p) => p.wait('.term-launch'), { layout: row(['launch', 50], [col('chat', 'term'), 50]) }],
  ['add-menu-layout', async (p) => { await p.click('#tab-add-term'); await p.click('#wb-add-menu [data-action="wb-layout-menu"]'); await p.wait('#wb-layout-menu:not([hidden])'); }],
  // 15 · Icon…
  ['icon-letters', iconDialog],
  ['icon-found', async (p) => { await p.click('#project-list [data-project="atlas"]', { button: 'right' }); await p.click('.ds-menu.is-open [data-act="shl-icon"], .ds-menu.is-open [data-action="shl-icon"]'); }],
  ['icon-crop', async (p) => { await iconDialog(p); await p.file('.shl-icon__file', 'harbour.png', picture(640, 400)); await p.wait('.shl-icon__crop canvas, .shl-icon__crop img'); }],
  ['icon-unsupported', (p) => p.click('#shl-proj'), { scene: 'no-own-icon' }],
  // 16 · the usage history
  ['usage-day', usage('day')],
  ['usage-week', usage('week')],
  ['usage-unavailable', usage('week'), { scene: 'no-usage' }],
  // 17
  ['waiting-open', async (p) => { await p.wait('#approvals-btn:not([hidden])'); await p.click('#approvals-btn'); }, { scene: 'waiting' }],
  // 18 · Add project
  ['add-project', (p) => p.click('.shl-rail__add')],
  ['add-project-make', async (p) => { await p.click('.shl-rail__add'); await p.wait('.ds-dlg.is-open'); await p.type('lagoon'); await p.key('Tab'); await p.type('/tmp/crundi-shots/lagoon'); await p.key('Enter'); await p.until(`/Make this folder/.test(document.body.innerText)`); }],
  // 19 · a question, a form refused, the toasts
  ['ask', dialog(`CrundiDS.ask({ title: 'Remove Atlas?', body: 'Its files stay where they are.', confirm: 'Remove', danger: true })`)],
  ['form-refused', async (p) => { await dialog(`CrundiDS.form({ title: 'New branch', okLabel: 'Create', fields: [{ name: 'name', label: 'Name', value: 'fix/login', required: true, mono: true }], onOk: () => ({ ok: false, error: 'A branch named fix/login is already there', field: 'name' }) })`)(p); await p.click('.ds-dlg.is-open .ds-btn--primary'); await p.wait('.ds-dlg.is-open .ds-dlg__err:not([hidden])'); }],
  ['toast-info', toast('Nothing new to show for this version.', ''), { soon: true }],
  ['toast-success', toast('Project added', 'success'), { soon: true }],
  ['toast-error', toast('Could not reach the server', 'error'), { soon: true }],
  // 20 · the date and time picker
  ['picker-date', picker('date', '2027-01-14')],
  ['picker-time', picker('time', '09:30')],
  // 21 · before the app
  ['boot-slow', (p) => p.until(`/taking a while/.test(document.getElementById('boot-note').textContent)`, 9000), { scene: 'hang', bare: true }],
  ['signin', (p) => p.wait('#login-password'), { scene: 'signed-out', signedOut: true }],
  ['signin-wrong', async (p) => { await p.wait('#login-password'); await signIn(p, '000000'); await p.wait('.ar-say > *'); }, { scene: 'signed-out', signedOut: true }],
  ['signin-waiting', async (p) => { await p.click('#oauth-btn-google'); await p.wait('.ar-code'); }, { scene: 'provider', signedOut: true }],
  ['first-run', (p) => p.wait('#setup-pw'), { scene: 'first-run', signedOut: true }],
  ['restore', (p) => p.click('#setup-restore-link'), { scene: 'first-run', signedOut: true }],
  // 23 · too old for the server; a newer page
  ['too-old', (p) => p.wait('#update-required'), { scene: 'old', bare: true, session: { crundi_gate_reload: '1.23.0' } }],
  ['new-version', (p) => p.eval(`void CrundiNotices.sync(() => {})`)],
  // 24
  ['whats-new', (p) => p.until(`window.CrundiWhatsNew && CrundiWhatsNew.isOpen()`, 9000), { scene: 'whatsnew' }],
  // 25 · one screen of each area (delivery 1 looks for what is broken there; 4a and 4b add their own states)
  ['tab-kanban', tab('kanban')], ['tab-factories', tab('factories')], ['tab-git', tab('git')], ['tab-settings', tab('settings')],
  ['tab-cru', async (p) => { await p.click('#shl-mark'); await p.quiet(900); }],
];
