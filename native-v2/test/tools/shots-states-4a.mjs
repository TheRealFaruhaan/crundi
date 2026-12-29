// Delivery 4a's pictures (docs/build/redesign-8-4a.md 15.2), the ones with a
// web twin: Kanban, Factories, the editor, a run, Git and Files.
import { tab, wide } from './shots-kit.mjs';
import { PASSPHRASE } from '../../../scripts/seed-tabs-try.mjs';

// ─── How to reach things ───
const chain = (...fns) => async (p) => { for (const f of fns) await f(p); };
const wait = (sel) => (p) => p.wait(sel);
const quiet = (ms) => (p) => p.quiet(ms);
const click = (sel, o) => (p) => p.click(sel, o);
const js = (code) => (p) => p.eval(code);
/** A real press on the first button on screen that says `text` (all of it, or a RegExp of it), inside `within`. */
const press = (text, within = 'body', o) => async (p) => {
  const says = text instanceof RegExp ? `${text}.test(t)` : `t === ${JSON.stringify(text)}`;
  await p.until(`(() => { document.querySelectorAll('[data-shot]').forEach((n) => n.removeAttribute('data-shot'));
    const n = [...document.querySelectorAll(${JSON.stringify(within)})].flatMap((w) => ['button,[role=button],[role=menuitem],[role=option],[role=radio],[role=switch],[role=combobox],[aria-haspopup],a', 'label'].flatMap((s) => [...w.querySelectorAll(s)])).find((b) => { if (!b.getClientRects().length) return false;
      return [b.textContent.replace(/\\s+/g, ' ').trim(), b.getAttribute('aria-label') || '', b.title || ''].some((t) => ${says}); });
    if (n) n.setAttribute('data-shot', '1'); return n; })()`);
  await p.click('[data-shot]', o);
};

const KAN = '#kanban-panel';
const card = (title) => `(() => [...document.querySelectorAll('${KAN} [data-ktask]')].find((c) => c.textContent.includes(${JSON.stringify(title)})))()`;
const onCard = (title, sel) => async (p) => { await p.eval(`${card(title)}.querySelector(${JSON.stringify(sel)}).setAttribute('data-shot-c', '1')`); await p.click('[data-shot-c]'); };
const ORCHARD = { project: 'orchard', layout: null, scene: '4a' };
const kan = (how, o) => [chain(tab('kanban'), ...(how ? [how] : [])), { ...ORCHARD, ...o }];
const RICH = 'Sell a crate of pears';

/** What this delivery's seed adds to the lists every screen shows, so that only these scenes show it (shots-front.mjs). */
export const own = { projects: ['orchard', 'kiln', 'ferry', 'loom', 'mill', 'try-git', 'try-two', 'clash', 'attic'], factories: /^f_shots_/ };
const REFUSED = (why) => () => ({ ok: false, error: why });
export const scenes = {
  '4a': { answers: {} },
  '4a-no-board': { answers: { '/api/kanban': REFUSED('the board’s file cannot be read') } },
  // Somebody else saved the factory, or the file, that is open here.
  '4a-changed': { answers: {}, posts: { '/api/factories': { ok: false, conflict: true, error: 'It was changed elsewhere since you opened it' } } },
  // docs/notice.md is another one on disk than the one that was opened.
  '4a-notice': { answers: { '/api/files/read': (d) => (/^# Notice/.test(d.content || '') ? { ...d, content: d.content.replace('first Monday', 'second Tuesday'), rev: 'an-invented-rev' } : d) } },
  // An upload the server refuses; one that is never answered.
  '4a-upload-refused': { answers: {}, posts: { '/api/files/upload': { ok: false, error: 'There is no room left on the disk' } } },
  '4a-upload-waits': { answers: {}, hang: ['/api/files/upload'] },
  // The repository moved while a question about it stood open.
  '4a-stale': { answers: {}, posts: { '/api/git/do': { ok: false, code: 'stale', error: 'Something changed since this was asked', preview: { act: 'branch-delete', title: 'Delete feature/clash?', body: '4 commits are on no other branch', note: '', confirm: 'Delete', danger: true, token: 'an-invented-token', files: [], moreFiles: 0, moreCommits: 0, conflicts: null,
    commits: [['b41c7e2', 'Clash: say what clashes'], ['969d05f', 'Clash: a file of its own'], ['c1000ea', 'Clash: its own README'], ['f33182e', 'Clash: another port']].map(([short, subject]) => ({ hash: short.padEnd(40, '0'), short, subject, date: '2026-01-01T09:45:00Z', author: 'Ada Lovelace' })) } } } },
  // Signed in as somebody who works here with you.
  '4a-collaborator': { answers: { '/api/state': (d) => ({ ...d, role: 'collaborator' }) } },
  // A server from before what the spec's 3.1 names.
  '4a-old': { answers: { '/api/handshake': (d) => ({ ...d, server: { ...d.server, capabilities: d.server.capabilities.filter((c) => !/^(kanban-card-run|factory-|git-|files-)/.test(c)) } }) } },
  // Phase 2 (next-2.md E): a card's run line with a long text of several lines, on every card that has a run.
  '4a-run-long': { answers: { '/api/kanban': (d) => runLong(d) } },
};
const RUN_LONG = 'Waiting for you: Shop dev wants to run a command\nnpm run deploy -- --crates all --prices this-week\nand then the photos of the pears';
/** Every task's run (where it has one) given RUN_LONG as its line, wherever the board keeps its tasks. */
function runLong(d) {
  const walk = (v) => (Array.isArray(v) ? v.map(walk) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'run' && x && typeof x === 'object' && x.id ? { ...x, line: RUN_LONG, tone: 'warn' } : walk(x)])) : v);
  return walk(d);
}

// ─── Factories ───
const FAC = '.fac-tab', DLG = '.fac-dlg:not([hidden])';
const fac = (how, o) => [chain(tab('factories'), wait(`${FAC} .fac-fitem, ${FAC} .fac-rlist > *`), quiet(500), ...(how ? [how] : [])), { ...ORCHARD, ...o }];
const GIT = { project: 'try-git', layout: null, scene: '4a' };

const item = (name) => `[...document.querySelectorAll('${FAC} .fac-fitem')].find((x) => x.textContent.includes(${JSON.stringify(name)}))`;
/** One factory of the list, open under its row. */
const factory = (name) => async (p) => {
  await p.until(item(name));
  if (!(await p.eval(`!!${item(name)}.querySelector('.is-open, .ds-btn')`))) { await p.eval(`${item(name)}.querySelector('.ds-lrow').setAttribute('data-shot-f', '1')`); await p.click('[data-shot-f]'); }
  await p.quiet(300);
};
/** Its editor, drawn and fitted. */
const FF = '.ff-editor';
const editor = (name, how, o) => fac(chain(factory(name), press('Edit', '.fac-fitem'), wait(`${FF} .react-flow__node`), quiet(1500), ...(how ? [how] : [])), o);
/** The start form on a factory, its fields filled in one after the other. */
const form = (name, ...words) => async (p) => { await factory(name)(p); await press('Start', '.fac-fitem')(p); await p.quiet(500); for (const [i, w] of words.entries()) { if (i) await p.key('Tab'); if (w) await p.type(w); } };
const CATALOGUE = ['Season catalogue', 'The autumn catalogue', 'Twelve pages, with the quinces.', '', 'A file for the printer.', 'Twelve pages\nEvery price is right'];
/** A person of the team; a step on the canvas; a line of it. */
const person = (name) => chain(press(name, `${FF} .ff-team`), quiet(400));
const step = (id) => chain(click(`${FF} .react-flow__node[data-id="${id}"]`), quiet(400));
const line = (from, to) => chain(js(`document.querySelector('${FF} .react-flow__edge[aria-label="Edge from ${from} to ${to}"]').dispatchEvent(new MouseEvent('click', { bubbles: true }))`), quiet(400));
const down = (sel) => js(`(() => { for (const b of document.querySelectorAll(${JSON.stringify(sel + ',' + sel + ' *')})) if (b.scrollHeight > b.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(b).overflowY) && b.tagName !== 'TEXTAREA') b.scrollTop = b.scrollHeight; })()`);
const more = (what) => chain(click(`${FF} .ff-bar .ds-ib[aria-haspopup], ${FF} .ff-bar .ds-ib[aria-label^="More"]`), press(what, '.ds-menu'), quiet(400));
/** A Finish taken from its port and held over a step. */
const dragFinish = (from, to) => async (p) => {
  await p.eval(`(() => { const mid = (n) => { const r = n.getBoundingClientRect(); return { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true, cancelable: true, button: 0, buttons: 1, view: window }; };
    const a = document.querySelector('${FF} [data-id="${from}"] .ff-h-out.finish'), b = mid(document.querySelector('${FF} [data-id="${to}"]'));
    a.dispatchEvent(new MouseEvent('mousedown', mid(a))); document.dispatchEvent(new MouseEvent('mousemove', { ...b, clientX: b.clientX - 60 })); document.dispatchEvent(new MouseEvent('mousemove', b)); })()`);
  await p.quiet(500);
};

/** A run of the project in front, opened from the list. */
const run = (title, how, o) => fac(chain(press(new RegExp(title), `${FAC} .fac-pn`), wait(`${FF} .react-flow__node`), quiet(2200), ...(how ? [how] : [])), o);
const PEARS = 'Sell a crate of pears';
const inside = (project) => ({ project });

// ─── Git ───
const G = '#git-panel';
const git = (how, o) => [chain(tab('git'), wait(`${G} .gt-f, ${G} .gt-empty`), quiet(1200), ...(how ? [how] : [])), { ...GIT, ...o }];
const gfile = (file, staged = 0, at = G) => chain(click(`${at} [data-gt="f-open"][data-file="${file}"][data-staged="${staged}"]`), quiet(900));
const SERVER = gfile('src/server.js');
/** The graph; a commit of it by its words, with its menu. */
const graph = (...fns) => chain(press('Graph', G), wait(`${G} .gt-g`), quiet(900), ...fns);
const mark = (find, o) => async (p) => { await p.until(find); await p.eval(`(() => { document.querySelectorAll('[data-shot]').forEach((n) => n.removeAttribute('data-shot')); ${find}.setAttribute('data-shot', '1'); })()`); await p.click('[data-shot]', o); await p.quiet(700); };
/** One more chosen, with Ctrl held: each row looked for again, since a choice draws the list anew. */
const also = (find) => async (p) => { await p.until(find); await p.eval(`${find}.dispatchEvent(new PointerEvent('click', { bubbles: true, ctrlKey: true, pointerType: 'mouse' }))`); await p.quiet(500); };
const row = (words) => `[...document.querySelectorAll('.gt-g')].find((r) => r.textContent.includes(${JSON.stringify(words)}))`;
const commit = (words, o) => mark(row(words), o);
const ref = (name, o = { button: 'right' }) => mark(`document.querySelector('.gt-g [data-gt="ref"][data-name="${name}"]')`, o);
const typed = (sel, text) => chain(click(sel), (p) => p.type(text), quiet(900));
const panel = (kind, w, how, o) => [chain(quiet(1200), ...(how ? [how] : [])), { ...GIT, layout: wide(kind, w, o && o.project === 'orchard' ? 'live:$director' : null), ...o }];
const CELL = '#term-grid';

// ─── Files ───
const L = '#files-panel';
const files = (how, o) => [chain(tab('files'), wait(`${L} .fl-f`), quiet(900), ...(how ? [how] : [])), { ...ORCHARD, ...o }];
const entry = (path, at) => `[...document.querySelectorAll('${at || L} .fl-f[data-fpath]')].find((n) => ('/' + n.getAttribute('data-fpath').replace(/\\\\/g, '/')).endsWith('/${path}') && n.getClientRects().length)`;
/** Folders unfolded, one inside the other. */
const unfold = (...paths) => chain(...paths.map((f) => mark(`(${entry(f)} || document.createElement('i')).querySelector('.fl-tg')`)));
/** A file opened, by a double press. */
const open = (path) => async (p) => { await mark(entry(path))(p); await p.eval(`${entry(path)}.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))`); await p.quiet(1100); };
/** The panel beside a chat is a list: a folder is opened the same way. */
const openIn = (path) => async (p) => { await mark(entry(path, '#term-grid'))(p); await p.eval(`${entry(path, '#term-grid')}.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))`); await p.quiet(1100); };
const CRATES = chain(unfold('src', 'src/shop'), open('src/shop/crates.js'));
/** Words at the end of the first line. */
const write = (words) => chain(click(`${L} .cm-line`), (p) => p.type(words), quiet(500));
const upload = (...names) => (p) => p.eval(`(() => { const make = document.createElement.bind(document); document.createElement = (t, o) => { const n = make(t, o); if (t === 'input') { document.createElement = make; n.click = () => { const d = new DataTransfer(); for (const f of ${JSON.stringify(names)}) d.items.add(new File([new Uint8Array(240000)], f)); n.files = d.files; n.dispatchEvent(new Event('change')); }; } return n; };
  document.querySelector('${L} [aria-label^="Upload"]').click(); })()`);

export const states = [
  // ─── Kanban ───
  // 1, 2, 3
  ['kanban-board', ...kan(null, { small: true })],
  ['kanban-card-menu', ...kan(chain(onCard(RICH, '[data-kmenu]'), press('Move to', '.ds-menu')))],
  ['kanban-subtask-menu', ...kan(onCard(RICH, '[data-ktodo-menu]'))],
  ['kanban-list', ...kan(press('List', KAN), { small: true })],
  // 4
  ['kanban-trash', ...kan(press(/^Trash/, KAN))],
  ['kanban-history', ...kan(press('History', KAN))],
  // 5
  ['kanban-edit', ...kan(chain(onCard(RICH, '[data-kmenu]'), press('Edit', '.ds-menu')))],
  ['kanban-add', ...kan(press('Add task', '.kan-bar'))],
  ['kanban-attachments', ...kan(onCard(RICH, '[data-kclip]'))],
  ['kanban-typing', ...kan(chain(press('Add task', `${KAN} [data-kcol="todo"]`), (p) => p.type('A bench by the pond')))],
  // 6
  ...[700, 470, 350].map((w) => [`kanban-panel-${w}`, wait('.kan-root .kan-card'), { ...ORCHARD, layout: wide('kanban', w, 'live:$director') }]),
  // 7
  ['kanban-could-not-load', ...kan(null, { scene: '4a-no-board' })],
  // Phase 2 (docs/build/next-2-review/compare.md rows 5 and 12): the Director's chat, whose first message is the
  // factory's long prompt (sent by Crundi), folded; a card's run line with a long text of several lines.
  ['fold-director', chain(wait('.cc-log .cc-user'), js(`document.querySelector('.cc-log .cc-user').scrollIntoView({ block: 'start' })`), quiet(400)), { ...ORCHARD, layout: 'live:$director' }],
  ['kanban-run-long', ...kan(null, { scene: '4a-run-long' })],
  ...[470].map((w) => [`kanban-run-long-${w}`, wait('.kan-root .kan-card'), { ...ORCHARD, scene: '4a-run-long', layout: wide('kanban', w, 'live:$director') }]),

  // ─── Factories ───
  // 8, 9
  ['factories', ...fac(null, { small: true })],
  ['factories-chosen', ...fac(factory('Orchard website'))],
  ['factories-templates', ...fac(press(/^Templates/, FAC))],
  ['factories-new', ...fac(press('New factory', FAC))],
  // 10
  ['start-field', ...fac(chain(form(...CATALOGUE.slice(0, 3)), press('Start a factory', FAC), quiet(500)), GIT)],
  ['start-secret', ...fac(chain(form(...CATALOGUE), press('Start a factory', FAC), wait(DLG)), GIT)],
  ['start-warning', ...fac(chain(form(...CATALOGUE), press('Start a factory', FAC), wait(DLG), (p) => p.type(PASSPHRASE), press('Unlock', DLG), wait(`${FAC} .fac-msg__act`), quiet(400), js(`document.querySelector('${FAC} .fac-msg__act').scrollIntoView({ block: 'center' })`)), GIT)],
  // 11
  ['factories-runs', ...fac(press('All runs', FAC))],
  // 12
  ...[['card', 'Card to To do'], ['time', 'Monday morning prices'], ['webhook', 'An order that failed']].map(([k, name]) => [`trigger-${k}`, ...fac(chain(press(new RegExp('^' + name), FAC), wait(DLG)))]),
  ['trigger-webhook-more', ...fac(chain(press(/^An order that failed/, FAC), wait(DLG), js(`(() => { const b = document.querySelector('.fac-dlg__body'); b.scrollTop = b.scrollHeight; })()`)))],
  // 13
  ['factories-cleanup', ...fac(chain(press('Cleanup', FAC), wait(DLG), quiet(900)))],

  // ─── The editor ───
  // 14, 15
  ['editor', ...editor('Orchard website', null, { small: true })],
  ['editor-closed', ...editor('Orchard website', chain(press('Close all', FF), quiet(600), press(/^Zoom to fit|^Fit/, FF), quiet(600)))],
  // 16, 17
  ['editor-manager', ...editor('Orchard website', chain(person('Shop lead'), down(`${FF} .ff-right`)))],
  ['editor-finish', ...editor('Orchard website', chain(person('Shop lead'), press(/^Finish goes to:/, FF)))],
  ['editor-models', ...editor('Orchard website', chain(person('Phone developer'), press(/^Model and effort:/, FF)))],
  ['editor-autocompact', ...editor('Orchard website', chain(person('Shop lead'), press(/^Auto-compact:/, FF)))],
  // 18
  ['editor-decision', ...editor('Season catalogue', step('which'))],
  ['editor-wait', ...editor('Season catalogue', step('proof'))],
  ['editor-line', ...editor('Season catalogue', line('good', 'which'))],
  // 19
  ['editor-settings', ...editor('Season catalogue', down(`${FF} .ff-right`))],
  // 20
  ['editor-issues', ...editor('Harvest calendar', press(/to fix|error|problem/i, `${FF} .ff-bar`))],
  // 21
  ['editor-drag-finish', ...editor('Orchard website', dragFinish('looklead', 'dir'))],
  // 22
  ['editor-dry-run', ...editor('Season catalogue', chain(more('Dry run'), press('Start a dry run', FF), quiet(400), press('Hand off', FF), quiet(400)))],
  // 23
  ['editor-changed', ...editor('Season catalogue', chain(step('proof'), click(`${FF} .ff-right input`), (p) => p.type(' '), quiet(1900)), { scene: '4a-changed' })],
  ['editor-old-server', ...editor('Orchard website', person('Shop lead'), { scene: '4a-old' })],

  // ─── A run ───
  // 24
  ['run', ...run(PEARS, null, { small: true })],
  ['run-step', ...run(PEARS, step('planner'))],
  // 25, 26
  ['run-waiting', ...run('The kiln’s temperature', null, inside('kiln'))],
  ['run-paused', ...run('The last ferry', null, inside('ferry'))],
  ['run-crashed', ...run('The loom’s pattern', null, inside('loom'))],
  ['run-finished', ...run('The mill grinds', null, inside('mill'))],
  ['run-pause-choice', ...run(PEARS, press('Pause', FF))],
  // 27
  ['run-replay', ...run(PEARS, chain(js(`(() => { const r = document.querySelector('.ff-replay input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(r, 34); r.dispatchEvent(new Event('input', { bubbles: true })); })()`), quiet(700)))],
  // 28
  ['run-transcript', ...run(PEARS, chain(step('basketdev'), quiet(1500)))],
  // 29, 30 (the failed turn is the newest line of the detail)
  ['run-detail', ...run(PEARS, chain(press('Detail', FF), quiet(600)), { small: true })],
  ['run-lanes', ...run(PEARS, chain(press('Detail', FF), quiet(400), press(/^Department/, '.ff-detail'), press(/^Shop/, '.ds-menu'), quiet(400)))],
  // 31, 32
  ...[560, 440, 367].flatMap((w) => ['tree', 'canvas'].map((v) => [`bench-${v}-${w}`, chain(wait(v === 'tree' ? '.fac-tree [role=treeitem], .fac-tree .ds-trow' : '.react-flow__node'), quiet(1500)), { ...ORCHARD, layout: wide('factory', w, 'live:$director'), store: { 'crundi.facBench.view': `"${v}"` } }])),
  ['bench-waiting', chain(wait('.fac-wcard'), quiet(500)), { ...ORCHARD, project: 'kiln', layout: wide('factory', 560, null) }],
  ['bench-no-run', chain(wait('.fac-idle__start'), quiet(500)), { ...ORCHARD, project: 'attic', layout: wide('factory', 560, null) }],

  // ─── Git ───
  // 33, 34
  ['git-changes', ...git(SERVER, { small: true })],
  ['git-unified', ...git(chain(SERVER, press('Unified', G), quiet(500)))],
  ['git-lines', ...git(chain(SERVER, press('Unified', G), quiet(500), mark(`document.querySelector('${G} .gd-no--pick')`), js(`[...new Set([...document.querySelectorAll('${G} .gd-no--pick')].map((n) => n.parentElement))][3].querySelector('.gd-no--pick').dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }))`), quiet(400)))],
  ['git-whole', ...git(chain(SERVER, press('Show the whole file', G), quiet(700)))],
  // 35
  ['git-repos', ...git(gfile('index.html'), { project: 'try-two' })],
  ['git-repo-picker', ...git(click(`${G} [data-gt="repo-pick"]`))],
  // 36
  ['git-graph', ...git(graph(), { small: true })],
  ['git-graph-search', ...git(graph(typed(`${G} [data-gt="g-q"]`, 'login')))],
  ['git-graph-chosen', ...git(graph(...['Ready: step 4', 'Ready: step 5', 'Ready: step 6'].map((t) => also(row(t)))))],
  // 37
  ['git-commit', ...git(graph(commit('Dev: README'), quiet(700)))],
  ['git-merge-commit', ...git(graph(commit('Merge branch \'main\' into dev'), quiet(700)))],
  ['git-merge-side', ...git(graph(commit('Merge branch \'main\' into dev'), quiet(700), mark(`document.querySelector('.gt-cdp button:last-of-type')`)))],
  // 38
  ['git-branches', ...git(chain(click(`${G} [data-gt="branches"]`), quiet(900)))],
  ['git-branch-new', ...git(chain(click(`${G} [data-gt="branches"]`), quiet(900), typed('.gt-branches input', 'fix/basket')))],
  ['git-stashes', ...git(chain(click(`${G} [data-gt="stashes"]`), quiet(900)))],
  // 39
  ['git-menu-commit', ...git(graph(commit('Dev: README', { button: 'right' })))],
  ['git-menu-branch', ...git(graph(ref('feature/ready')))],
  ['git-menu-worktree', ...git(graph(ref('fix/login')))],
  ['git-menu-tag', ...git(graph(ref('v1.0.3')))],
  ['git-menu-file', ...git(mark(`document.querySelector('${G} .gt-f[data-file="src/server.js"]')`, { button: 'right' }))],
  // 40
  ['git-merge', ...git(graph(ref('feature/clash'), press(/^Merge/, '.ds-menu'), quiet(1200)))],
  ['git-reset', ...git(graph(commit('Routes: add route 18', { button: 'right' }), press(/^Reset/, '.ds-menu'), quiet(900), press(/^Throw the changes away/, '.ds-dlg'), quiet(900)))],
  ['git-delete', ...git(graph(ref('feature/clash'), press(/^Delete/, '.ds-menu'), quiet(900)))],
  ['git-stale', ...git(graph(ref('feature/clash'), press(/^Delete/, '.ds-menu'), quiet(900), press('Delete', '.ds-dlg'), quiet(900)), { scene: '4a-stale' })],
  // 41
  ['git-under-way', ...git(null, { project: 'clash' })],
  ...[['choose', 'src/clock.js'], ['deleted', 'src/chimes.js'], ['resolved', 'docs/keeper.md']].map(([k, f]) => [`git-conflict-${k}`, ...git(chain(mark(`document.querySelector('${G} [data-gt="f-open"][data-conflict][data-file="${f}"]')`), quiet(700)), { project: 'clash', small: k === 'choose' })]),
  ['git-conflict-edit', ...git(chain(mark(`document.querySelector('${G} [data-gt="f-open"][data-conflict][data-file="src/clock.js"]')`), quiet(500), press('Edit', G), quiet(700)), { project: 'clash' })],
  // 42
  ['git-compare', ...git(graph(ref('feature/ready'), press(/^Compare/, '.ds-menu'), quiet(1500)))],
  ['git-history', ...git(chain(SERVER, press('File history', G), quiet(1500)))],
  ['git-blame', ...git(chain(SERVER, press('Blame', G), quiet(1500)))],
  // 43 (the running one is last: the server knows of it until it has failed)
  ['git-no-repository', ...git(null, { project: 'attic' })],
  ['git-collaborator', ...git(gfile('src/server.js', 1), { project: 'harbour', scene: '4a-collaborator' })],
  // 44
  ['git-panel', ...panel('git', 420)],
  ['git-panel-diff', ...panel('git', 420, gfile('src/server.js', 0, CELL))],
  ['git-panel-graph', ...panel('git', 420, chain(press('Graph', CELL), quiet(1200)))],
  ['git-panel-conflict', ...panel('git', 420, chain(mark(`document.querySelector('${CELL} [data-gt="f-open"][data-conflict][data-file="src/clock.js"]')`), quiet(700)), { project: 'clash' })],
  // 45
  ['git-old-server', ...git(SERVER, { scene: '4a-old' })],
  ['git-failed', ...git(chain(typed(`${G} [data-gt="s-msg"], ${G} textarea`, 'An unread step'), mark(`document.querySelector('${G} [data-gt="commit"]')`), quiet(1500)))],
  ['git-running', ...git(chain(typed(`${G} [data-gt="s-msg"], ${G} textarea`, 'A step taken slowly'), mark(`document.querySelector('${G} [data-gt="commit"]')`), quiet(1500)))],

  // ─── Files ───
  // 46
  ['files', ...files(CRATES, { small: true })],
  // 47
  ['files-list', ...files(press('List', L))],
  ['files-search', ...files(typed(`${L} input[type="search"], ${L} input`, 'crate'))],
  ['files-nothing', ...files(typed(`${L} input[type="search"], ${L} input`, 'scarecrow'))],
  // 48
  ['files-menu', ...files(chain(unfold('src', 'src/shop'), mark(entry('src/shop/page.js'), { button: 'right' })))],
  ['files-chosen', ...files(chain(unfold('docs'), ...['docs/notice.md', 'docs/picking.md', 'docs/prices.pdf'].map((f) => also(entry(f)))))],
  ['files-cut', ...files(chain(unfold('docs'), mark(entry('docs/picking.md')), (p) => p.key('x', { ctrl: true }), quiet(500)))],
  // 49
  ['files-uploading', ...files(chain((p) => p.scene('4a-upload-refused'), upload('row-7.jpg'), quiet(900), (p) => p.scene('4a-upload-waits'), upload('row-8.jpg', 'row-9.jpg'), quiet(1200)))],
  // 50
  ['files-editing', ...files(chain(CRATES, write(' Counted on Monday.')))],
  ['files-question', ...files(chain(CRATES, write(' Counted on Monday.'), press(/^Close/, `${L} .is-on, ${L} [role=tab], ${L} .fl-tabs`), quiet(600)))],
  // 51
  ['files-changed', ...files(chain(unfold('docs'), open('docs/notice.md'), write(' for visitors'), (p) => p.scene('4a-notice'), press('Refresh', L), quiet(1200)))],
  // 52
  ['files-find', ...files(chain(CRATES, click(`${L} .cm-line`), (p) => p.key('f', { ctrl: true }), quiet(500), (p) => p.type('crate'), quiet(600)))],
  // 53
  ['files-picture', ...files(chain(unfold('public'), open('public/orchard.png')))],
  ['files-pdf', ...files(chain(unfold('docs'), open('docs/prices.pdf'), quiet(1200)))],
  ['files-too-large', ...files(chain(unfold('data'), open('data/harvest.csv')))],
  // 54
  ['files-windows', ...git(chain(gfile('src/weather.js'), press('Open in a window', G), quiet(900), tab('files'), ...['src/shop/page.js', 'src/shop/crates.js'].map((f) => js(`void CrundiFiles.open('orchard', '${f}', { apart: true })`)), quiet(1200), js(`document.querySelector('.fw-bar button').click()`), quiet(4200)), { ...ORCHARD, small: true })],
  // 55
  ['files-panel', ...panel('files', 420, wait(`${CELL} .fl-f`), { project: 'orchard' })],
  ['files-panel-file', ...panel('files', 420, chain(...['src', 'src/shop', 'src/shop/crates.js'].map(openIn)), { project: 'orchard' })],
  ['files-outside', ...panel('files', 420, chain(wait(`${CELL} [data-fup]`), js(`document.querySelector('${CELL} [data-fup]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))`), quiet(1200)), { project: 'orchard' })],
];
