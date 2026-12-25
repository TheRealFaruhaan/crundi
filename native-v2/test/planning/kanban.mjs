import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
// Kanban and its task form (run by test/planning.mjs): the web's board
// (docs/build/redesign-7a.md, 3.1) with v2's checks: a column's list draws
// only the cards on screen, a scroll redraws that column alone, the idle
// board draws no frames and no view of it. With the stand-in Claude
// (tools/stub-server.sh) a card starts a run, and its line opens it.

let T;
const PA = (p) => p.planningArea ?? {};
const K = (p) => PA(p).kanban;
const A = (p) => PA(p).ask;
const modal = (p) => !!PA(p).pointerModal;
const menu = (p) => PA(p).menu;
const dialog = (p) => PA(p).dialog ?? p.dialog;
const answerDialog = (ok, value = '') => T.ui('dialog-answer', ok ? 'true' : 'false', value);
const pick = (id) => T.ui('menu-pick', id);
const col = (p, st) => K(p)?.columns?.find((c) => c.status === st && !c.other);
const cardBy = (p, title) => K(p)?.columns?.flatMap((c) => c.cards.map((x) => ({ ...x, status: c.status }))).find((x) => x.title === title);
const kpost = (body) => T.api.http('POST', '/api/kanban', { project: 'demo', ...body });
const renders = (p, v) => p.renders?.[v] ?? 0;
const ids = (p) => menu(p)?.items?.map((i) => i.id).join();
const CARD_MENU = 'add-subtask,attach,brainstorm,edit,move,delete';
/** Through the X server: what the driver has no name for (the Menu key, a right press). */
const x11 = (...a) => { try { execFileSync('xdotool', a.map(String), { stdio: 'ignore' }); return true; } catch { return false; } };

export async function run(T_, t) {
  T = T_;
  // ── The empty board ──
  await T.ui('tab', 'kanban');
  await T.until('the board loads with four columns', (p) => K(p)?.state === 'ok' && K(p).columns.length === 4
    && K(p).columns.map((c) => c.label).join() === 'Backlog,To do,In progress,Done');
  await t.sleep(400);
  await T.snap('planning', 'kanban-empty');

  // The toolbar's Add task: one form (title, column, description).
  await T.act('kanban-act', 'add-task');
  await T.until('Add task asks for a title, a column and a description', (p) => A(p)?.title === 'Add task' && A(p).description === ''
    && A(p).choices.join() === 'backlog,todo,in_progress,done' && A(p).choiceLabels.join() === 'Backlog,To do,In progress,Done' && A(p).ok === 'Add task' && modal(p));
  await T.snap('planning', 'kanban-add-task');
  await T.act('ask-answer', 'true', 'Write the plan', 'in_progress', 'All of it');
  await T.until('the task lands in In progress, with its description', (p) => cardBy(p, 'Write the plan')?.desc === 'All of it' && cardBy(p, 'Write the plan').status === 'in_progress');
  await T.act('kanban-act', 'add-task');
  await T.until('the column picked last is remembered', (p) => A(p)?.choice === 'in_progress');
  await T.act('ask-answer', 'false');
  await T.until('Cancel closes it', (p) => !A(p) && !modal(p));

  // "+ Add task" at a column's end: the blank card; Enter adds and stays open.
  await T.act('kanban-act', 'add-task-inline', '', 'backlog');
  await T.until('the blank card opens in Backlog', (p) => col(p, 'backlog')?.adding);
  await T.act('kanban-type-task', 'First card');
  await T.act('kanban-commit-task', 'First card', 'true');
  await T.until('Enter adds it, the blank card stays', (p) => cardBy(p, 'First card')?.status === 'backlog' && col(p, 'backlog').adding);
  await T.act('kanban-commit-task', 'Second card', 'false');
  await T.until('leaving it adds and closes', (p) => cardBy(p, 'Second card') && !col(p, 'backlog').adding);

  // Subtasks: the row opens on a card, Enter adds, the progress counts.
  const first = cardBy(await T.props(), 'First card');
  t.check('a card without subtasks is compact', first.compact, first);
  await T.act('kanban-act', 'add-subtask', first.id);
  await T.until('the new subtask row opens', (p) => cardBy(p, 'First card').adding && !cardBy(p, 'First card').compact);
  await T.act('kanban-commit-todo', 'Step one', 'true');
  await T.until('the subtask is added', (p) => cardBy(p, 'First card').total === 1);
  await T.act('kanban-commit-todo', 'Step two', 'false');
  await T.until('a second, and the row closes', (p) => cardBy(p, 'First card').total === 2 && !cardBy(p, 'First card').adding);
  const c1 = cardBy(await T.props(), 'First card');
  await T.act('kanban-toggle', c1.id, c1.todos[0].id, 'true');
  await T.until('ticking counts it done', (p) => cardBy(p, 'First card').done === 1);

  // The card's menu: what its row of buttons was.
  await T.act('kanban-act', 'card-menu', c1.id);
  await T.until('the card\'s "…" opens its menu', (p) => ids(p) === CARD_MENU && menu(p).title === 'First card' && K(p).menu?.task === c1.id);
  await t.sleep(300);
  await T.snap('planning', 'kanban-card-menu');
  // (A live update: the menu stays, and follows its card.)
  await kpost({ action: 'updateTask', taskId: c1.id, description: 'Said elsewhere' });
  await T.until('a change from elsewhere leaves the menu open', (p) => cardBy(p, 'First card').desc === 'Said elsewhere' && ids(p) === CARD_MENU);
  await T.until('…under its button, where the card now has it', (p) => { const b = K(p).boxes.controls.find((c) => c.id === c1.id && c.control === 'menu'); return b && Math.abs(menu(p).y - b.y) < b.h + 8; });
  await pick('move');
  // A submenu beside the menu (the web's sub), the menu staying open; Esc closes the submenu alone, then the menu.
  await T.until('Move to: the columns beside the menu, the card\'s own ticked', (p) => ids(p) === CARD_MENU && menu(p)?.side?.items.filter((i) => i.id.startsWith('to:')).map((i) => i.label + (i.on ? '*' : '')).join() === 'Backlog*,To do,In progress,Done');
  await T.key('Escape');
  await T.until('Esc closes the submenu alone', (p) => menu(p) && !menu(p).side && ids(p) === CARD_MENU);
  await T.key('Escape');
  await T.until('Esc closes the menu', (p) => !menu(p) && !K(p).menu);
  await kpost({ action: 'updateTask', taskId: c1.id, description: '' });
  await T.until('as it was', (p) => cardBy(p, 'First card').desc === '');

  // The subtask's "…": the shared menu (Mark done, Attach media, Rename, Delete).
  await T.act('kanban-todo-menu', c1.id, c1.todos[1].id, '700', '300');
  await T.until('the subtask menu', (p) => ids(p) === 'done,media,rename,delete' && menu(p).items[0].label === 'Mark done' && menu(p).items[3].danger);
  await t.sleep(300); // the menu's frame on screen before the snap (F45)
  await T.snap('planning', 'kanban-subtask-menu');
  await pick('done');
  await T.until('Mark done ticks it', (p) => cardBy(p, 'First card').done === 2);
  await T.act('kanban-todo-menu', c1.id, c1.todos[1].id, '700', '300');
  await T.until('…and then it says Mark not done', (p) => menu(p)?.items[0].label === 'Mark not done');
  await pick('done');
  await T.until('which unticks it', (p) => cardBy(p, 'First card').done === 1);
  await T.act('kanban-todo-menu', c1.id, c1.todos[1].id, '700', '300');
  await T.until('the menu once more', (p) => !!menu(p));
  await pick('rename');
  await T.until('Rename asks', (p) => dialog(p)?.title === 'Rename subtask' && JSON.stringify(dialog(p)).includes('Step two'));
  await t.sleep(200);
  await T.key('a', ['Control']);
  await T.key('Step 2');
  await T.key('Return');
  await T.until('the subtask is renamed', (p) => cardBy(p, 'First card').todos[1].text === 'Step 2');
  // The subtask's Attach media: the web's openMediaModal, its media alone, uploads linked to it (F44).
  const MM = (p) => PA(p).mediaModal;
  const scratch = join(T.OUT, 'scratch'); mkdirSync(scratch, { recursive: true });
  const png = join(scratch, 'step.png');
  writeFileSync(png, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
  await T.act('kanban-todo-menu', c1.id, c1.todos[1].id, '700', '300');
  await T.until('the menu again', (p) => !!menu(p));
  await pick('media');
  await T.until('Subtask media opens: attached here, nothing yet', (p) => MM(p)?.title === 'Subtask media' && MM(p).attachedHere && MM(p).loaded && MM(p).cards.length === 0 && MM(p).empty === 'Nothing attached here yet');
  await T.ui('workspace:pick-next', png);
  await T.act('media-modal-upload');
  await T.until('Upload links it to the subtask', (p) => MM(p)?.cards.length === 1 && MM(p).cards[0].link?.type === 'todo' && MM(p).cards[0].link.todoId === c1.todos[1].id && p.toast === 'Uploaded 1 file');
  await T.until('its picture loads', (p) => MM(p)?.cards[0].thumb);
  await t.sleep(300); await T.snap('planning', 'kanban-subtask-media');
  await T.act('media-modal-view', MM(await T.props()).cards[0].id);
  await T.until('View: the lightbox over it', (p) => MM(p)?.lightbox === 'step.png');
  await T.act('media-modal-lb-close');
  await T.until('the lightbox closes, the modal stays', (p) => MM(p) && !MM(p).lightbox);
  await T.act('media-modal-close');
  await T.until('Close; the board counts the subtask\'s media', (p) => !MM(p) && cardBy(p, 'First card').todos[1].media === 1);
  await T.act('kanban-act', 'media');
  const mk = await T.until('the toolbar\'s Media: the Kanban\'s, with the chips', (p) => MM(p)?.title === 'Media \u00b7 Kanban' && !MM(p).attachedHere && MM(p).kind === 'kanban' && MM(p).cards.some((c) => c.name === 'step.png'));
  // Jump to source closes the modal from inside the modal's own click (it
  // updated itself while being updated: 8ae9afae's audit), then the Kanban.
  await T.act('media-modal-jump', MM(mk).cards.find((c) => c.name === 'step.png').id);
  await T.until('Jump to source: the modal closes on the Kanban, the client up', (p) => !MM(p) && p.tab === 'kanban' && !T.exited);
  // The attachments (`.kan-clip`): 56 squares under the paperclip, right
  // edges together; it blocks nothing; Esc or a press
  // elsewhere closes it; a scroll of the board too.
  {
    const none = cardBy(await T.props(), 'First card');
    t.check('no paperclip on a card with nothing attached', none.media === 0 && !K(await T.props()).boxes.controls.some((c) => c.id === none.id && c.control === 'clip'), none);
    await T.act('kanban-act', 'card-menu', c1.id);
    await T.until('the card\'s menu', (p) => !!menu(p));
    await pick('attach');
    await T.until('Attach media: the task\'s media', (p) => MM(p)?.title === 'Task media' && MM(p).loaded);
    await T.ui('workspace:pick-next', png);
    await T.act('media-modal-upload');
    await T.until('uploaded to the task', (p) => MM(p)?.cards.length === 1 && MM(p).cards[0].link?.type === 'task');
    await T.act('media-modal-close');
    await T.until('the card counts it', (p) => !MM(p) && cardBy(p, 'First card').media === 1 && K(p).boxes.controls.some((c) => c.id === c1.id && c.control === 'clip'));
    const fc = cardBy(await T.props(), 'First card');
    const clipBox = (p) => K(p).boxes.controls.find((c) => c.id === fc.id && c.control === 'clip');
    const cb0 = clipBox(await T.props());
    t.check('the paperclip is on the card', !!cb0, K(await T.props()).boxes.controls.filter((c) => c.id === fc.id));
    if (cb0) {
      await T.mouse('move', cb0.x + cb0.w / 2, cb0.y + cb0.h / 2);
      await t.sleep(150);
      const cb = clipBox(await T.props()) || cb0;
      await T.mouse('click', cb.x + cb.w / 2, cb.y + cb.h / 2);
      const op = await T.until('a click on the paperclip opens its strip', (p) => K(p).clip?.task === fc.id);
      const pop = K(op).clip.pop;
      t.check('the strip is just under the paperclip, right edges together', Math.abs(pop.x + pop.w - (cb.x + cb.w)) < 1.5 && Math.abs(pop.y - (cb.y + cb.h + 4)) < 1.5, { pop, btn: cb });
      await T.key('Escape');
      await T.until('Esc closes it', (p) => !K(p).clip);
      await T.mouse('click', cb.x + cb.w / 2, cb.y + cb.h / 2);
      await T.until('the paperclip opens it again', (p) => K(p).clip?.task === fc.id);
      await T.mouse('click', cb.x + cb.w / 2, cb.y + cb.h / 2);
      await T.until('…and a second click on it closes it', (p) => !K(p).clip);
      await T.mouse('click', cb.x + cb.w / 2, cb.y + cb.h / 2);
      await T.until('open once more', (p) => K(p).clip?.task === fc.id);
      // A press on the board's toolbar goes through (nothing is blocked) and closes it.
      const p1 = await T.props();
      const col = K(p1).boxes.cols[0];
      await T.mouse('click', col.x + col.w / 2, col.y + 12);
      await T.until('a press elsewhere closes it', (p) => !K(p).clip);
    }
  }
  await T.until('closed', (p) => !MM(p));
  await T.act('kanban-todo-menu', c1.id, c1.todos[1].id, '700', '300');
  await T.until('the menu again', (p) => !!menu(p));
  await pick('delete');
  await T.until('the subtask is deleted', (p) => cardBy(p, 'First card').total === 1);

  // Edit: the same form, in one step and one post.
  const edits = async () => (await T.api.http('GET', '/api/kanban?project=demo')).body.board.history.filter((h) => h.action === 'task.update').length;
  const e0 = await edits();
  await T.act('kanban-act', 'edit-task', c1.id);
  await T.until('Edit task: title, column and description', (p) => A(p)?.title === 'Edit task' && A(p).value === 'First card' && A(p).choice === 'backlog' && A(p).ok === 'Save');
  await T.snap('planning', 'kanban-edit');
  await T.act('ask-answer', 'true', 'First card, edited', 'todo', 'What it is about');
  await T.until('saved and moved to To do', (p) => { const c = cardBy(p, 'First card, edited'); return c?.status === 'todo' && c.desc === 'What it is about'; });

  const e1 = await edits();
  t.check('an edit of all three is one line of History', e1 - e0 === 1, { e0, e1 });
  // The same form with real keys (F232): Enter submits a line, Ctrl+Enter
  // the description, and nothing panics (the answer is deferred).
  await T.act('kanban-act', 'edit-task', c1.id);
  await T.until('Edit task again, its title selected', (p) => A(p)?.title === 'Edit task' && A(p).value === 'First card, edited');
  await T.key('First card, keyed');
  await T.key('Tab'); await T.key('Tab'); // the column, the description
  await T.key('a', ['Control']);
  await T.key('Keyed words');
  await T.key('Return', ['Control']);
  await T.until('Ctrl+Enter in the description saves it', (p) => { const c = cardBy(p, 'First card, keyed'); return !A(p) && !modal(p) && c?.desc === 'Keyed words'; });
  const ck = cardBy(await T.props(), 'First card, keyed');
  await T.act('kanban-todo-menu', ck.id, ck.todos[0].id, '700', '300');
  await T.until('the subtask menu once more', (p) => !!menu(p));
  await pick('rename');
  await T.until('Rename subtask, its text there', (p) => dialog(p)?.title === 'Rename subtask' && JSON.stringify(dialog(p)).includes('Step one'));
  await t.sleep(200);
  await T.key('a', ['Control']);
  await T.key('Step 1');
  await T.key('Return');
  await T.until('Enter in Rename subtask renames it', (p) => !dialog(p) && !modal(p) && cardBy(p, 'First card, keyed').todos[0].text === 'Step 1');
  await T.act('kanban-act', 'add-task');
  await T.until('Add task once more', (p) => A(p)?.title === 'Add task');
  await T.key('Keyed task');
  await T.key('Return');
  await T.until('Enter in Add task adds it', (p) => !A(p) && !modal(p) && !!cardBy(p, 'Keyed task'));
  t.check('the client is still up after the Enters', !!K(await T.props()));

  // Drag to move: a real mouse drag from Backlog's card to the Done column.
  const second = cardBy(await T.props(), 'Second card');
  const boxes = await T.until('the boxes are measured', (p) => K(p).boxes.cards.some((b) => b.id === second.id) && K(p).boxes.cols.length === 4);
  const sb = K(boxes).boxes.cards.find((b) => b.id === second.id);
  const done = K(boxes).boxes.cols.find((b) => b.status === 'done');
  const sx = sb.x + sb.w / 2, sy = sb.y + 10;
  await T.mouse('move', sx, sy);
  await T.mouse('down', sx, sy);
  for (let i = 1; i <= 8; i++) { await T.mouse('move', sx + (done.x + done.w / 2 - sx) * i / 8, sy + (done.y + 40 - sy) * i / 8); await t.sleep(30); }
  await T.until('the drop line is in Done', (p) => K(p).drag?.id === second.id && K(p).drag.status === 'done');
  await T.snap('planning', 'kanban-drag');
  await T.mouse('up', done.x + done.w / 2, done.y + 40);
  await T.until('the card moved to Done', (p) => cardBy(p, 'Second card')?.status === 'done' && !K(p).drag);

  // F213: a click whose press and release come in one frame leaves no card held.
  {
    const c = K(await T.props()).boxes.cards.find((b) => b.status === 'todo') ?? K(await T.props()).boxes.cards[0];
    await T.mouse('click', c.x + c.w / 2, c.y + c.h - 6);
    await t.sleep(200);
    const p = await T.props();
    t.check('a one-frame click on a card leaves it not held', K(p).held === false && !K(p).drag, { held: K(p).held, drag: K(p).drag });
  }

  // F135: a card held near the wide board's right or left edge scrolls it
  // sideways (the web's wbScrollTick). A narrower window makes the four
  // columns wider than the board (not yet stacked).
  await T.d.send({ cmd: 'resize', w: 1060, h: 860 });
  const nb = await T.until('the board overflows sideways', (p) => { const cs = K(p)?.boxes?.cols ?? []; const d0 = cs.find((b) => b.status === 'done'); const b0 = cs.find((b) => b.status === 'backlog'); return d0 && b0 && cs.length === 4 && d0.x + d0.w > 1060 - 4 && b0.x > 0; });
  const bc = K(nb).boxes.cards.find((b) => b.status === 'backlog' && b.id !== second.id) ?? K(nb).boxes.cards.find((b) => b.status === 'todo');
  const back0 = K(nb).boxes.cols.find((b) => b.status === 'backlog').x;
  const ex = bc.x + bc.w / 2, ey = bc.y + 10;
  await T.mouse('move', ex, ey);
  await T.mouse('down', ex, ey);
  for (let i = 1; i <= 6; i++) { await T.mouse('move', ex + (1060 - 20 - ex) * i / 6, ey); await t.sleep(30); }
  const backX = (p) => K(p)?.boxes?.cols?.find((b) => b.status === 'backlog')?.x;
  const right = await T.until('held at the right edge, the board scrolls right', (p) => K(p).drag && backX(p) < back0 - 60);
  // (F225: a failure says where the drag and the board were, and the suite
  // goes on to the next screens.)
  if (!right) { const p = await T.props(); console.log('  (edge scroll:', JSON.stringify({ held: K(p)?.held, gpuiDrag: K(p)?.gpuiDrag, drag: K(p)?.drag, back0, back: backX(p), card: bc, cols: K(p)?.boxes?.cols }), ')'); }
  t.check('…and the card is still held', !!right && !!K(right).drag, right && K(right).drag);
  if (right) {
    for (let i = 1; i <= 6; i++) { await T.mouse('move', 1060 - 20 - (1060 - 20 - (back0 - 4)) * i / 6, ey); await t.sleep(30); }
    const left = await T.until('held at the left edge, it scrolls back', (p) => K(p).drag && Math.abs(backX(p) - back0) < 2);
    if (!left) { const p = await T.props(); console.log('  (left edge:', JSON.stringify({ drag: K(p)?.drag, back0, back: backX(p), at: back0 - 4, cols: K(p)?.boxes?.cols }), ')'); }
  }
  await T.mouse('move', ex, ey);
  await T.mouse('up', ex, ey);
  await T.until('dropped where it was', (p) => !K(p).drag);
  await T.d.send({ cmd: 'resize', w: 1400, h: 860 });

  // Live: a change from elsewhere shows without a reload.
  await kpost({ action: 'addTask', title: 'From the server', status: 'todo' });
  await T.until('a server-side change arrives live', (p) => cardBy(p, 'From the server')?.status === 'todo');

  // Delete, Trash, Restore; History.
  const srv = cardBy(await T.props(), 'From the server');
  await T.act('kanban-act', 'del-task', srv.id);
  await T.until('deleted, the Trash counts it', (p) => !cardBy(p, 'From the server') && K(p).trash === 1);
  await T.act('kanban-act', 'view-trash');
  await T.until('the Trash lists it and the deleted subtask', (p) => K(p).view === 'trash' && K(p).deletedTasks[0]?.text === 'From the server' && K(p).deletedTodos.some((x) => x.text === 'Step 2'));
  await t.sleep(300);
  await T.snap('planning', 'kanban-trash');
  await T.act('kanban-act', 'restore-task', srv.id);
  await T.until('Restore brings it back', (p) => K(p).trash === 0);
  await T.act('kanban-act', 'view-history');
  await T.until('History lists the changes, newest first', (p) => K(p).view === 'history' && K(p).history.length >= 5 && /\d\d:\d\d$/.test(K(p).history[0].ts));
  await t.sleep(300);
  await T.snap('planning', 'kanban-history');
  await T.act('kanban-act', 'view-board');
  await T.until('back to the board', (p) => K(p).view === 'board' && cardBy(p, 'From the server'));

  // ── v2: a long column draws only what is on screen ──
  for (let i = 0; i < 60; i++) await kpost({ action: 'addTask', title: `Bulk ${String(i).padStart(2, '0')}`, status: 'backlog' });
  const many = await T.until('sixty more cards in Backlog', (p) => col(p, 'backlog')?.cards.length >= 60, 30000);
  await t.sleep(500);
  const drawn = (await T.props());
  const shown = K(drawn).boxes.cards.filter((b) => b.status === 'backlog').length;
  t.check('only the cards on screen are drawn', shown > 0 && shown < 30, { shown, total: many && col(many, 'backlog')?.cards.length });
  const bl = K(drawn).boxes.cols.find((b) => b.status === 'backlog');
  t.check('a long column is capped at the board', bl && bl.h < 900, bl);
  const before = drawn.renders || {};
  const m = T.frames.mark();
  for (let i = 0; i < 40; i++) { await T.mouse('wheel', bl.x + bl.w / 2, bl.y + bl.h / 2, { dy: -60 }); await t.sleep(8); }
  await t.sleep(300);
  const after = await T.props();
  const f = T.frames.since(m);
  console.log(`  kanban scroll frames: ${JSON.stringify(f)}`);
  t.check('a scroll redraws its column alone (no toolbar, no other view)', renders(after, 'kanban-toolbar') === (before['kanban-toolbar'] ?? 0) && renders(after, 'kanban-overlay') === (before['kanban-overlay'] ?? 0), { before, after: after.renders });
  const later = K(after).boxes.cards.filter((b) => b.status === 'backlog').map((b) => b.id);
  t.check('the column scrolled (other cards on screen)', later.length > 0 && later.join() !== K(drawn).boxes.cards.filter((b) => b.status === 'backlog').map((b) => b.id).join());
  await T.settle(500, 6000);
  const still0 = (await T.props()).renders, idle = T.frames.mark();
  await t.sleep(3000);
  const quiet = T.frames.since(idle), still1 = (await T.props()).renders;
  t.check('the idle board draws no frames', quiet.frames === 0, quiet);
  t.check('…and none of its views is drawn for 3 s', Object.keys(still1).filter((k) => k.startsWith('kanban')).every((k) => still1[k] === still0[k]), { still0, still1 });

  await layoutList(t);
  await byKeys(t);
  await runLine(t);

  // F173: a card shown from elsewhere (Cru's show_in_crundi) is centred in its
  // column (scrollIntoView({block:'center'})), and each show does it again.
  {
    const ids = col(await T.props(), 'backlog').cards.map((c) => c.id);
    const target = ids[Math.floor(ids.length / 2)];
    const centred = (p) => { const c = K(p)?.boxes?.cards?.find((b) => b.id === target); const k = K(p)?.boxes?.cols?.find((b) => b.status === 'backlog'); return c && k && Math.abs((c.y + c.h / 2) - (k.y + k.h / 2)) < 80; };
    for (let i = 0; i < 60; i++) await T.mouse('wheel', bl.x + bl.w / 2, bl.y + bl.h / 2, { dy: 120 });
    await t.sleep(300);
    const off = (await T.props());
    t.check('the card to show is off screen first', !K(off).boxes.cards.some((b) => b.id === target), target);
    await T.act('kanban-show', target);
    const s1 = await T.until('shown: the card flashed and centred in its column', (p) => K(p).flash === target && centred(p), 6000);
    if (!s1) { const p = await T.props(); console.log('  (show:', JSON.stringify({ target, flash: K(p)?.flash, card: K(p)?.boxes?.cards?.find((b) => b.id === target), col: K(p)?.boxes?.cols?.find((b) => b.status === 'backlog'), n: K(p)?.boxes?.cards?.length }), ')'); }
    t.check('…centred', !!s1);
    await T.until('…the flash over', (p) => !K(p).flash, 6000);
    for (let i = 0; i < 30; i++) { await T.mouse('wheel', bl.x + bl.w / 2, bl.y + bl.h / 2, { dy: 120 }); await t.sleep(8); }
    await T.until('scrolled back to the top: the card off screen', (p) => !K(p).boxes.cards.some((b) => b.id === target), 6000);
    await T.act('kanban-show', target);
    const s2 = await T.until('shown again after its flash: centred again', (p) => K(p).flash === target && centred(p), 6000);
    t.check('…a second show brings it back (its own count)', !!s2);
    await T.until('…the flash over', (p) => !K(p).flash, 6000);
  }

  // The panel in a workbench pane: the narrow board stacks its columns.
  await T.act('open-pane', 'kanban');
  await T.ui('tab', 'workbench');
  await T.until('a Kanban pane on the workbench', (p) => p.panes?.includes('panel:kanban') && p.tab === 'workbench');
  await t.sleep(600);
  await T.snap('planning', 'kanban-panel');
  // F173: the stacked board brings a shown card into sight too.
  {
    const ids = col(await T.props(), 'backlog').cards.map((c) => c.id);
    const target = ids[ids.length - 5];
    t.check('the stacked board: the card off screen first', !K(await T.props()).boxes.cards.some((b) => b.id === target), target);
    await T.act('kanban-show', target);
    await T.until('…shown: drawn in the stacked board', (p) => K(p).flash === target && K(p).boxes.cards.some((b) => b.id === target), 6000);
    await T.until('…the flash over', (p) => !K(p).flash, 6000);
  }
  await T.ui('tab', 'kanban');
}

/** The List: a folding section a column, rows with their second line, its own menu, a drag to another section. */
async function layoutList(t) {
  await T.act('kanban-act', 'layout', '', 'list');
  const l = await T.until('List: the board as rows', (p) => K(p).shows === 'list' && K(p).boxes.cards.length > 0);
  t.check('only the rows on screen are drawn', K(l).boxes.cards.length < 40, K(l).boxes.cards.length);
  await t.sleep(300);
  await T.snap('planning', 'kanban-list');
  await T.act('kanban-act', 'fold', '', 'col:backlog');
  const f = await T.until('a section folds: its rows go', (p) => K(p).folds.includes('col:backlog') && !K(p).boxes.cards.some((b) => b.status === 'backlog') && K(p).boxes.cards.some((b) => b.status === 'done'));
  const plan = cardBy(f, 'Write the plan'), srv = cardBy(f, 'From the server');
  t.check('a row\'s second line: the start of its text', plan.sub === 'All of it', plan);
  t.check('…or its subtasks', /^Subtasks \d\/\d/.test(cardBy(f, 'First card, keyed').sub), cardBy(f, 'First card, keyed'));
  // A row dragged to another section.
  const box = (p, id) => K(p).boxes.cards.find((b) => b.id === id);
  const from = box(f, srv.id), to = box(f, plan.id);
  t.check('both rows on show', !!from && !!to, { from, to });
  if (from && to) {
    const [fx, fy, tx, ty] = [from.x + 80, from.y + from.h / 2, to.x + 80, to.y + 4];
    await T.mouse('move', fx, fy); await T.mouse('down', fx, fy);
    for (let i = 1; i <= 8; i++) { await T.mouse('move', fx + (tx - fx) * i / 8, fy + (ty - fy) * i / 8); await t.sleep(30); }
    await T.until('over another section, the row lands before its first', (p) => K(p).drag?.id === srv.id && K(p).drag.status === 'in_progress' && K(p).drag.before === plan.id);
    await T.snap('planning', 'kanban-list-drag');
    await T.mouse('up', tx, ty);
    await T.until('dropped: it is In progress, before it', (p) => { const c = col(p, 'in_progress').cards.map((x) => x.id); return !K(p).drag && c.indexOf(srv.id) === 0 && c.indexOf(plan.id) === 1; });
  }
  // The row's own press opens the form; right click its menu.
  const at = box(await T.props(), plan.id);
  await T.mouse('click', at.x + 80, at.y + at.h / 2);
  await T.until('a press on a row opens Edit task', (p) => A(p)?.title === 'Edit task' && A(p).value === 'Write the plan');
  await T.act('ask-answer', 'false');
  await T.until('closed', (p) => !A(p));
  const win = (await T.props()).window;
  const m = x11('mousemove', win.x + at.x + 80, win.y + at.y + at.h / 2, 'click', '3') && await T.until('a right click opens its menu', (p) => ids(p) === CARD_MENU);
  if (m) {
    await pick('add-subtask');
    await T.until('Add subtask shows the board for this visit, the row open', (p) => K(p).shows === 'board' && K(p).layout === 'list' && cardBy(p, 'Write the plan').adding);
    await T.key('Escape');
    await T.until('Esc closes the line', (p) => !cardBy(p, 'Write the plan').adding);
  }
  await T.act('kanban-act', 'fold', '', 'col:backlog');
  await T.act('kanban-act', 'layout', '', 'board');
  await T.until('Board again, nothing folded', (p) => K(p).shows === 'board' && K(p).layout === 'board' && !K(p).folds.length);
}

/** Move to, with the keys alone (the Menu key through the X server: the driver has no name for it). */
async function byKeys(t) {
  const p0 = await T.until('the card to move is on show', (p) => K(p).boxes.cards.some((b) => b.id === cardBy(p, 'Write the plan').id));
  const c = cardBy(p0, 'Write the plan'), b = K(p0).boxes.cards.find((x) => x.id === c.id);
  await T.mouse('move', b.x + b.w / 2, b.y + 12);
  await t.sleep(200);
  await T.mouse('click', b.x + b.w / 2, b.y + 12); // the keys are on the card now
  await t.sleep(200);
  if (!x11('key', 'Menu')) { console.log('  (no xdotool: skipped Move to by the keys)'); return; }
  const o = await T.until('the Menu key opens the card\'s menu, the keys on it', (p) => ids(p) === CARD_MENU && menu(p).ring);
  if (!o) return;
  for (let i = 0; i < 6 && menu(await T.props())?.hi !== 'move'; i++) await T.key('Down');
  await T.key('Return');
  // (Its rows open beside the menu, the keys in them.)
  await T.until('Move to opens', (p) => menu(p)?.side?.items.some((i) => i.id === 'to:done') && menu(p).side.ring);
  for (let i = 0; i < 6 && menu(await T.props())?.side?.hi !== 'to:done'; i++) await T.key('Down');
  await T.key('Return');
  await T.until('Enter on Done moves the card there', (p) => cardBy(p, 'Write the plan')?.status === 'done' && !menu(p));
  await kpost({ action: 'moveTask', taskId: c.id, status: 'in_progress', index: 0 });
}

/** A run a card started: its line on the card, and the press that opens it (the stand-in Claude only). */
async function runLine(t) {
  const post = (path, body) => T.api.http('POST', path, body).then((r) => r.body);
  const projDir = `/tmp/crundi-devtest-${new URL(T.SERVER).port}/proj`;
  try { execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: projDir }); execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'init'], { cwd: projDir }); } catch { /* already a repository */ }
  const fac = (await post('/api/factories', { action: 'fromTemplate', templateId: 'tpl_pair', name: 'Cards team' }))?.factory;
  const before = (await T.api.http('GET', '/api/factory-triggers')).body?.triggers || [];
  const trig = fac && (await post('/api/factory-triggers', { action: 'save', trigger: { name: 'Card to To do', project: 'demo', factoryId: fac.id, kind: 'kanban', kanban: { status: 'todo' }, cr: { title: '{{card.title}}', sections: { goal: 'A goal', done: 'It is done' } } } }))?.trigger;
  t.check('a trigger for cards that enter To do', !!trig, { fac: fac?.id, before });
  if (!trig) return;
  const id = (await kpost({ action: 'addTask', title: 'Start a run', status: 'todo' })).body.task.id;
  const p = await T.until('the run a card started shows on it', (q) => /^Factory r\d+/.test(`Factory ${cardBy(q, 'Start a run')?.run?.short}`) && K(q).boxes.controls.some((c) => c.id === id && c.control === 'run'), 45000);
  if (p) {
    await t.sleep(400);
    await T.snap('planning', 'kanban-run-line');
    const line = K(p).boxes.controls.find((c) => c.id === id && c.control === 'run'), run = cardBy(p, 'Start a run').run;
    await T.mouse('move', line.x + 20, line.y + line.h / 2);
    await t.sleep(200);
    const now = K(await T.props()).boxes.controls.find((c) => c.id === id && c.control === 'run');
    await T.mouse('click', now.x + 20, now.y + now.h / 2);
    await T.until('a press on it opens that run in Factories', (q) => q.tab === 'factories' && JSON.stringify(PA(q).factories?.viewer ?? '').includes(run.id), 20000);
    await t.sleep(400);
    await T.snap('planning', 'kanban-run-opened');
    // Factories back on its library, as it was found (the tab keeps where it was, and the run goes below).
    await T.act('factories-act', 'sub-back');
    await post('/api/factory-runs', { action: 'stop', id: run.id });
  }
  await post('/api/factory-triggers', { action: 'delete', id: trig.id });
  await post('/api/factories', { action: 'delete', id: fac.id });
  await kpost({ action: 'deleteTask', taskId: id });
  await T.ui('tab', 'kanban');
  await T.until('the board again, the card gone', (q) => q.tab === 'kanban' && !cardBy(q, 'Start a run'));
}
