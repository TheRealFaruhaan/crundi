// Media and the one viewer (docs/build/redesign-8-4b.md 10), end to end
// against a fresh test server: the empty tab, Upload, files dropped, one that
// fails and Retry, the kinds and the links, This project and All, the media
// event, the viewer (a picture, a file it cannot show, Next, Esc, the keys
// back), Copy path, Delete, a subtask's dialog, going to the card and to the
// idea, the panel, and a tab that stands still. The Media checks that were in
// test/workspace.mjs and the dialog's of test/planning/kanban.mjs are here in
// the new words.
//
//   tools/stub-server.sh 4780
//   CRUNDI_TEST_SERVER=http://localhost:4780 CRUNDI_TEST_PORT=4781 NATIVE_BIN=… dbus-run-session -- xvfb-run -a -s "-screen 0 1440x900x24" node test/workspace/media.mjs
//
// Not seen here: a PDF, a video and a sound playing (they need the browser
// host), the system's open and save dialogs, a drag from another program (the
// files are handed to the window as the system hands them).

import * as t from '../lib.mjs';
import { picture } from '../tools/shots-kit.mjs';
import { mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const T = await t.begin('media');
const M = (s) => s.workspace.media, A = (s) => s.mediaArea, V = (s) => s.mediaArea.viewer, D = (s) => s.planningArea.mediaModal;
const act = (n, ...a) => T.ui(`workspace:${n}`, ...a), mine = (n, ...a) => T.ui(`media:${n}`, ...a), plan = (n, ...a) => T.ui(`planning:${n}`, ...a);
const snap = (f) => T.snap('workspace', f);
const names = (s) => M(s).cards.map((c) => c.name).sort().join(' ');
const card = (s, name) => M(s).cards.find((c) => c.name === name);
const post = (path, body) => T.api.http('POST', path, body);
const send = (name, more = {}) => post('/api/media/upload', { name, data: Buffer.from('invented ' + name).toString('base64'), project: 'demo', ...more });
const scratch = join(T.OUT, 'scratch');
rmSync(scratch, { recursive: true, force: true }); mkdirSync(scratch, { recursive: true });
const file = (name, data) => { const p = join(scratch, name); writeFileSync(p, data); return p; };
/** The kinds and the scope are a control whose words `find` does not know: pressed where they stand (a window of 1400). */
const KINDS = { All: 90, Pictures: 143, Videos: 206, Audio: 263, Files: 313 }, SCOPE = { 'This project': 1171, All: 1232 };
const seg = (of, word) => T.mouse('click', of[word], 107);
/** Files held over a place. (After a key GPUI takes nothing as under the mouse until it moves, files too.) */
const hold = async (x, y, ...paths) => { await T.mouse('move', x - 10, y - 10); await mine('hold', String(x), String(y), ...paths); await t.sleep(300); };
const middle = (b) => [b[0] + b[2] / 2, b[1] + b[2] / 2];
/** A press on something, by its words (the shell's `find`, which knows what the last frame drew). */
const press = async (words) => {
  let f;
  for (let i = 0; i < 20 && !(f = await T.ui('find', words))?.ok; i++) await t.sleep(150);
  if (f?.ok) await T.mouse('click', f.x + f.w / 2, f.y + f.h / 2);
  return t.check(`"${words}" is on the screen`, f?.ok, f);
};

// ─── Empty, then an upload ───
await T.ui('tab', 'media');
await T.until('nothing yet', (s) => M(s).state === 'ok' && M(s).cards.length === 0);
t.check('it offers Upload', (await T.ui('find', 'Upload'))?.ok);
await snap('media-empty');
await act('pick-next', file('logo.png', picture(640, 400)));
await act('media-upload');
await T.until('Upload adds a tile with its picture', (s) => card(s, 'logo.png')?.kind === 'image' && card(s, 'logo.png').thumb && s.toast === 'Uploaded 1 file');

// ─── Files dropped, one that fails, Retry ───
const zip = file('notes.zip', 'zz'), late = join(scratch, 'late.txt');
const over = [700, 500];
await hold(...over, zip, late);
t.check('held over the tab, it says what a drop does', A(await T.state()).tab.drop === 'Drop to upload', A(await T.state()).tab);
await snap('media-dropping');
await mine('let-go', ...over.map(String));
await T.until('the one that is there goes up, the one that is not is named', (s) => card(s, 'notes.zip')?.kind === 'other' && A(s).tab.failed.join() === 'Could not upload late.txt: It could not be read');
await snap('media-failed');
writeFileSync(late, 'here now');
await press('Retry');
await T.until('Retry sends it, and the line goes', (s) => card(s, 'late.txt') && A(s).tab.failed.length === 0 && !A(s).tab.uploading);

// ─── The kinds and the search, on what is loaded ───
await seg(KINDS, 'Pictures');
await T.until('Pictures', (s) => M(s).kind === 'image' && names(s) === 'logo.png');
await seg(KINDS, 'Files');
await T.until('Files', (s) => M(s).kind === 'files' && names(s) === 'late.txt notes.zip');
await seg(KINDS, 'Videos');
await T.until('no videos', (s) => M(s).kind === 'video' && M(s).cards.length === 0);
await seg(KINDS, 'All');
await act('media-search', 'NOTES');
await T.until('the search', (s) => names(s) === 'notes.zip');
await act('media-search', 'nothing-like-this');
await T.until('nothing matches', (s) => M(s).cards.length === 0);
await act('media-search', '');
await T.until('all of them again', (s) => M(s).cards.length === 3);

// ─── The event: a file from elsewhere ───
{
  const up = await send('from-elsewhere.zip');
  t.check('a file is uploaded elsewhere', up.body?.ok, up.body);
  await T.until('shows without a press', (s) => card(s, 'from-elsewhere.zip'), 5000);
}

// ─── A second project, This project and All ───
await post('/api/projects', { alias: 'other', name: 'Other', path: T.projDir + '-other', create: true });
{
  await T.settle();
  const r0 = (await T.state()).renders;
  await send('theirs.zip', { project: 'other' });
  await t.sleep(1200);
  const r1 = (await T.state()).renders;
  t.check('a file of another project: read again, and no tile and no bar is drawn', r1['media-tile'] === r0['media-tile'] && r1.media === r0.media, { was: r0, now: r1 });
}
await T.until('All is there for a person with a project', (s) => A(s).tab.project === 'demo' && !A(s).tab.all);
t.check("another project's is not here", !card(await T.state(), 'theirs.zip'));
await seg(SCOPE, 'All');
await T.until('All: theirs too, and where an upload goes', (s) => M(s).scope === 'all' && card(s, 'theirs.zip') && A(s).tab.drop === 'Drop to upload to Demo, the open project');
await snap('media-all');
await seg(SCOPE, 'This project');
await T.until('This project again', (s) => M(s).scope === 'project' && !card(s, 'theirs.zip'));
{
  // H15: the other project's list never shows under this one's name.
  await T.ui('select-project', 'other');
  await T.until('the other project: its own', (s) => names(s) === 'theirs.zip');
  await T.ui('select-project', 'demo');
  await T.until('and back', (s) => M(s).cards.length === 4 && !card(s, 'theirs.zip'));
}

// ─── The viewer ───
{
  await T.ui('toasts-clear');
  await T.settle();
  let s = await T.until('the tiles stand', (s) => card(s, 'logo.png')?.box);
  const order = M(s).cards.map((c) => c.name), at = order.indexOf('logo.png');
  await T.mouse('click', ...middle(card(s, 'logo.png').box));
  await T.until('a press on a tile: the viewer, on its picture', (s) => V(s)?.name === 'logo.png' && V(s).stage === 'picture' && V(s).at === at && V(s).of === 4 && M(s).lightbox === 'logo.png');
  t.check('it is no dialog', !(await T.state()).workspace.pointerModal);
  await snap('media-viewer');
  await T.key('Right');
  s = await T.until('Right: the next', (s) => V(s)?.at === (at + 1) % 4 && V(s).name === order[(at + 1) % 4]);
  t.check('a file it cannot show says so', V(s)?.stage === 'none', V(s));
  await snap('media-viewer-none');
  await T.key('Left');
  await T.until('Left: back on the picture', (s) => V(s)?.name === 'logo.png' && V(s).stage === 'picture');
  await T.key('Escape');
  await T.until('Esc closes it', (s) => V(s) === null && !M(s).lightbox && s.tab === 'media');
  await T.key('Enter');
  await T.until('the keys are back on its tile: Enter opens it again', (s) => V(s)?.name === 'logo.png');
  await act('lb-close');
  await T.until('and it closes for who asks', (s) => V(s) === null);
}

// ─── Copy path, Delete ───
{
  const s = await T.state(), logo = card(s, 'logo.png');
  await act('media-copy', logo.id);
  await T.until('Copy path', (s) => /\.png$/.test(s.workspace.copied));
  // (The kit's copy says so in its own toast, which the state's "toast" does not know.)
  t.check('…and it says so', (await T.ui('find', 'Path copied'))?.ok);
  await T.mouse('click', logo.box[0] + logo.box[2] - 9, logo.box[1] + logo.box[2] + 18);
  await T.until('"…": its menu', (s) => /Download.*Copy path.*Delete/.test(JSON.stringify(s.workspace.menu)));
  await snap('media-menu');
  await T.key('Escape');
  await T.until('Esc closes the menu', (s) => !s.workspace.menu);
  await act('media-delete', card(s, 'late.txt').id);
  await T.until('Delete asks, by its name', (s) => s.dialog?.danger && /late\.txt/.test(s.dialog.title) && /cannot be undone/.test(JSON.stringify(s.dialog)));
  await snap('media-delete');
  // Gone on the server meanwhile: the reason stands in the question.
  await post('/api/media/delete', { id: card(s, 'late.txt').id });
  await T.until('gone here too', (s) => !card(s, 'late.txt'));
  await T.ui('dialog-answer', 'true');
  await t.sleep(700);
  const st = await T.state();
  t.check('a refusal keeps the question, with its reason', st.dialog && /not found|no such|gone/i.test(JSON.stringify(st.dialog)), st.dialog);
  await T.ui('dialog-answer', 'false');
  await T.until('Cancel closes it', (s) => !s.dialog);
  await act('media-delete', card(s, 'notes.zip').id);
  await T.until('asked again', (s) => s.dialog?.danger);
  await T.ui('dialog-answer', 'true');
  await T.until('Delete deletes', (s) => !s.dialog && !card(s, 'notes.zip') && s.toast === 'Deleted');
}

// ─── A subtask's media in the dialog; going to the card ───
{
  const kpost = async (b) => (await post('/api/kanban', { project: 'demo', ...b })).body;
  await kpost({ action: 'addTask', title: 'Book the ferry', status: 'todo' });
  await T.ui('tab', 'kanban');
  const cards = (s) => s.planningArea.kanban.columns.flatMap((c) => c.cards);
  let s = await T.until('the card', (s) => cards(s).length === 1);
  const id = cards(s)[0].id;
  await kpost({ action: 'addTodo', taskId: id, text: 'Ask for the times' });
  s = await T.until('its subtask', (s) => cards(s)[0].todos.length === 1);
  const todo = cards(s)[0].todos[0].id;
  await plan('kanban-todo-menu', id, todo, '700', '300');
  await T.until('its menu', (s) => /Attach media/.test(JSON.stringify(s.planningArea.menu)));
  await T.ui('menu-pick', 'media');
  await T.until("Subtask media opens: nothing yet", (s) => D(s)?.title === 'Subtask media' && D(s).attachedHere && D(s).loaded && D(s).cards.length === 0 && D(s).empty === 'Nothing attached here yet');
  await snap('media-dialog-empty');
  const png = file('times.png', picture(300, 500));
  await hold(720, 450, png);
  await snap('media-dialog-dropping');
  await mine('let-go', '720', '450');
  s = await T.until('a file dropped on it is linked to the subtask', (s) => D(s)?.cards.length === 1 && D(s).cards[0].link?.type === 'todo' && D(s).cards[0].link.todoId === todo && s.toast === 'Uploaded 1 file');
  await T.until('its picture comes', (s) => D(s)?.cards[0].thumb);
  await snap('media-dialog');
  await plan('media-modal-view', D(s).cards[0].id);
  await T.until('the viewer over the dialog, with where it is linked', (s) => V(s)?.name === 'times.png' && V(s).linked === 'Subtask: Ask for the times');
  await T.key('Escape');
  await T.until('Esc closes the viewer alone', (s) => V(s) === null && D(s) && !D(s).lightbox);
  await T.key('Escape');
  await T.until('Esc again: the dialog; the board counts it', (s) => !D(s) && cards(s)[0].todos[0].media === 1);

  await T.ui('tab', 'media');
  await mine('show', 'link:kanban');
  s = await T.until('On cards: what hangs on one', (s) => M(s).link === 'kanban' && names(s) === 'times.png');
  await act('media-open', card(s, 'times.png').id);
  await T.until('its viewer', (s) => V(s)?.linked);
  await press('Subtask: Ask for the times');
  await T.until('Go to the card: the board, and the card flashes', (s) => V(s) === null && s.tab === 'kanban' && s.planningArea.kanban.flash === id, 6000);
  await mine('show', 'link:all');

  // An idea: opened.
  const node = (await post('/api/mindmap', { action: 'addNode', text: 'A map of the piers', project: 'demo' })).body;
  const nid = node?.node?.id || node?.id || (await T.api.http('GET', '/api/mindmap')).body?.mindmap?.nodes?.at(-1)?.id;
  await send('piers.zip', { link: { type: 'node', nodeId: nid } });
  await T.ui('tab', 'media');
  s = await T.until('the idea’s file', (s) => card(s, 'piers.zip'));
  await act('media-jump', card(s, 'piers.zip').id);
  await T.until('Go to the idea: the map, and the idea opens', (s) => s.tab === 'mindmap' && s.planningArea.mindmap.detail, 8000);
  await T.key('Escape');
}

// ─── The panel, and standing still ───
await T.ui('tab', 'workbench');
await act('chip', 'media');
await T.until('Media in a panel', (s) => s.panes?.includes('panel:media') && M(s).cards.some((c) => c.box));
await t.sleep(500);
await snap('media-panel');
await T.ui('tab', 'media');
await T.ui('toasts-clear');
await T.until('the tab again', (s) => M(s).state === 'ok');
{
  await T.settle();
  const r0 = (await T.state()).renders, m = T.frames.mark();
  await t.sleep(3000);
  const r1 = (await T.state()).renders, f = T.frames.since(m);
  const moved = Object.keys(r1).filter((k) => r1[k] !== r0[k]);
  t.check('3 s on the tab: nothing is drawn', moved.length === 0 && f.frames <= 1, { moved, frames: f.frames });
}
rmSync(scratch, { recursive: true, force: true });
await T.end();
