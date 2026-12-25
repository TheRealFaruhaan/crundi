#!/usr/bin/env node
// Files, end to end against a fresh test server (docs/build/redesign-8-4a.md 12): the tree and the list, search, the
// row menus, several rows, moves and copies, uploads (one that fails, a taken name), files in tabs and in windows, find
// and replace, unsaved at close, changed on disk, too large, pictures, and nothing drawn while nothing happens.
// Files' checks of test/workspace.mjs are here in the new screen's words.
//
//   native-v2/tools/stub-server.sh 4780
//   VK_ICD_FILENAMES=/usr/share/vulkan/icd.d/lvp_icd.json CRUNDI_TEST_SERVER=http://localhost:4780 CRUNDI_TEST_PORT=4781 NATIVE_BIN=… \
//     dbus-run-session -- xvfb-run -a -s "-screen 0 1440x900x24" node native-v2/test/workspace/files.mjs
//   kill $(cat /tmp/crundi-devtest-4780/server.pid)
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
// Uploads at a quarter of a megabyte a second, so one can be cancelled in the middle.
process.env.CRUNDI_TEST_UPLOAD_KBPS = process.env.CRUNDI_TEST_UPLOAD_KBPS || '256';
const png = join(here, '..', '..', 'crates', 'app', 'assets', 'icon-256.png');

export async function run(T, t) {
  const P = T.projDir, p = (...l) => join(P, ...l);
  const F = (s) => s.workspace.files, W = (s) => s.workspace.wins;
  const act = (n, ...args) => T.ui(`workspace:${n}`, ...args.map(String));
  const row = (s, path) => F(s).rows.find((r) => r.path === path);
  const tab = (s, path) => F(s).tabs.find((x) => x.title === path);
  const win = (s, path) => W(s).find((x) => x.title === path);
  const read = (path) => readFileSync(path, 'utf8');
  const middle = (b) => [b[0] + b[2] / 2, b[1] + b[3] / 2];
  const drawn = async (path) => { const s = await T.until(`${path.slice(P.length + 1)} is drawn`, (s) => row(s, path)?.at); await t.sleep(200); return row(await T.state(), path) || row(s || {}, path); };
  const press = async (path, kind = 'click', mods = []) => { const r = await drawn(path); if (r?.at) { const [x, y] = middle(r.at); await T.mouse(kind, x, y, { mods }); } };
  const more = async (path) => { const r = await drawn(path); if (!r?.more) return null; const [x, y] = middle(r.more); await T.mouse('move', x - 40, y); await T.mouse('move', x, y); await t.sleep(150); await T.mouse('click', x, y); await T.until('its menu', (s) => s.workspace.menu); return r.more; };
  const answer = async (words) => { await T.ui('dialog-answer', ...words); await t.sleep(150); };
  const names = (s) => F(s).rows.map((r) => r.name);
  const closeAll = async () => { const s = await T.state(); for (const x of [...F(s).tabs, ...W(s)]) await act('win-close', x.id); await t.sleep(200); };

  // ─── A project of its own ───
  for (const f of ['.git', 'src', 'docs', 'data', 'README.md']) rmSync(p(f), { recursive: true, force: true });
  for (const d of ['src/deep', 'docs', 'data']) mkdirSync(p(d), { recursive: true });
  writeFileSync(p('src/app.js'), 'function hello(name) {\n  // greet\n  const n = 42;\n  return "Hello, " + name;\n}\nmodule.exports = { hello };\n');
  writeFileSync(p('src/lib.rs'), 'pub fn add(a: i32, b: i32) -> i32 {\n    a + b\n}\n');
  writeFileSync(p('src/deep/inner.txt'), 'inner\n');
  writeFileSync(p('README.md'), '# Demo\n\nA demo project.\n');
  writeFileSync(p('docs/notes.txt'), 'new notes\n');
  for (const f of ['one', 'two', 'three']) writeFileSync(p(`docs/${f}.txt`), `${f}\n`);
  writeFileSync(p('data/large.csv'), 'a,b,c\n'.repeat(400000));
  writeFileSync(p('data/raw.dat'), Buffer.from([0, 1, 2, 3, 255, 254, 0, 0]));
  copyFileSync(png, p('data/shot.png'));
  writeFileSync(p('data/mark.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><circle cx="20" cy="20" r="18" fill="#6366f1"/></svg>\n');
  writeFileSync(p('data/paper.pdf'), '%PDF-1.1\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
  execSync('git init -q -b main && git config user.email t@example.com && git config user.name Tester && git add -A && git commit -qm init', { cwd: P, stdio: 'ignore' });
  const scratch = join(T.OUT, 'scratch');
  mkdirSync(scratch, { recursive: true });

  // ─── The tree (F1) ───
  await T.ui('tab', 'files');
  let s = await T.until('Files lists the project', (s) => F(s).state === 'ok' && row(s, p('src'))?.isDir && row(s, p('README.md')));
  if (!s) return;
  t.check('the crumbs end at the project', F(s).crumbs.at(-1) === 'proj', F(s).crumbs);
  t.check('a tree beside the file, 900 and up', F(s).wide && F(s).tree, { wide: F(s).wide, tree: F(s).tree });
  t.check('a size by a file, none by a folder', /\d/.test(row(s, p('README.md')).size) && !row(s, p('src')).size);
  await press(p('src'));
  await T.until('a press takes the row', (s) => F(s).selected === p('src') && !row(s, p('src')).open);
  await press(p('src'), 'dblclick');
  s = await T.until('a double click unfolds a folder', (s) => row(s, p('src'))?.open && row(s, p('src/app.js'))?.level === 1);
  { const r = await drawn(p('src')); await T.mouse('click', r.at[0] + 14, r.at[1] + r.at[3] / 2); }
  await T.until('its arrow folds it', (s) => !row(s, p('src'))?.open && !row(s, p('src/app.js')));
  await press(p('src'));
  await T.key('Right');
  await T.until('→ unfolds it', (s) => row(s, p('src'))?.open && row(s, p('src/app.js')));
  await T.key('Down'); await T.key('Right');
  await T.until('↓ → unfold the one in it', (s) => row(s, p('src/deep/inner.txt'))?.level === 2);
  await T.key('Left'); await T.key('Left'); await T.key('Left');
  await T.until('← goes back up and folds', (s) => !row(s, p('src'))?.open);
  // The list: the same folder, gone into.
  await act('files-view', 'list');
  s = await T.until('as a list', (s) => !F(s).tree && F(s).rows[0]?.name === '..');
  await press(p('src'), 'dblclick');
  await T.until('a double click goes into a folder', (s) => F(s).path === p('src') && names(s).includes('app.js'));
  await act('files-up');
  await T.until('Up goes to the parent', (s) => F(s).path === P);
  await act('files-view', 'tree');
  await T.until('a tree again', (s) => F(s).tree);

  // ─── Search (F2) ───
  await act('files-search', 'lib');
  await T.until('search finds by name, with its folder', (s) => F(s).searching && F(s).rows.some((r) => r.name === 'lib.rs' && /^src\/?$/.test(r.dir)));
  await act('files-search', 'nothing-like-this');
  await T.until('nothing found says so', (s) => /Nothing here is called/.test(F(s).empty));
  await act('files-escape');
  await T.until('cleared: the folder again', (s) => !F(s).searching && row(s, p('src')));

  // ─── New, rename, the menus (F3) ───
  await act('files-new', 'folder');
  await T.until('New folder asks its name', (s) => s.dialog?.form && /^New folder in /.test(s.dialog.title));
  // (The box has the keys. Empty, the action waits.)
  await T.key('src'); await answer(['true']);
  await T.until('a taken name keeps the form with why', (s) => s.dialog?.fields?.[0]?.error === 'src is already here');
  await answer(['false']);
  await act('files-new', 'folder');
  await T.until('the form again', (s) => s.dialog?.form);
  await T.key('made'); await answer(['true']);
  await T.until('the folder is there', (s) => row(s, p('made'))?.isDir && existsSync(p('made')));
  await act('files-open', p('README.md'));
  await T.until('README.md in a tab', (s) => tab(s, p('README.md'))?.state === 'text');
  await act('files-do', 'rename', p('README.md'));
  s = await T.until('Rename has the name in it', (s) => s.dialog?.title === 'Rename README.md' && s.dialog.fields[0].value === 'README.md');
  await answer(['true', 'a/b.md']);
  await T.until('a name that cannot be says why, the form stays', (s) => s.dialog?.fields?.[0]?.error);
  await answer(['false']);
  await act('files-do', 'rename', p('README.md'));
  await T.until('Rename again', (s) => s.dialog?.form);
  await answer(['true', 'READ.md']);
  await T.until('renamed, and its tab with it', (s) => row(s, p('READ.md')) && !row(s, p('README.md')) && tab(s, p('READ.md')) && s.toast === 'Renamed to READ.md');
  t.check('on disk', existsSync(p('READ.md')) && !existsSync(p('README.md')));
  await T.ui('toasts-clear');
  const at = await more(p('READ.md'));
  s = await T.state();
  const ids = s.workspace.menu?.items?.map((i) => i.id) || [];
  t.check('the row menu: open first, delete last and red, history and blame in a repository', ids[0] === 'open' && ids.at(-1) === 'delete' && s.workspace.menu.items.at(-1).danger && ['window', 'cut', 'copy', 'path', 'rename', 'history', 'blame', 'download'].every((i) => ids.includes(i)), ids);
  t.check('under the row\'s "…"', at && Math.abs(s.workspace.menu.y - (at[1] + at[3])) < 8, { at, y: s.workspace.menu?.y });
  await T.ui('menu-pick', 'path');
  await T.until('Copy path copies the whole path', (s) => s.workspace.copied === p('READ.md'));

  // ─── Cut, paste, several (F4, F5) ───
  await act('files-fold', p('docs'));
  await press(p('docs/one.txt'));
  await press(p('docs/two.txt'), 'click', ['shift']);
  s = await T.until('Shift takes the rows between', (s) => F(s).chosen.length >= 3);
  await press(p('docs/one.txt'));
  await press(p('docs/two.txt'), 'click', ['ctrl']);
  await T.until('Ctrl adds one', (s) => F(s).chosen.length === 2);
  await T.key('x', ['ctrl']);
  await T.until('Ctrl X marks both', (s) => F(s).clip?.op === 'cut' && row(s, p('docs/one.txt'))?.cut && row(s, p('docs/two.txt'))?.cut);
  await press(p('made'));
  await T.key('v', ['ctrl']);
  await T.until('Ctrl V moves them there', (s) => existsSync(p('made/one.txt')) && existsSync(p('made/two.txt')) && !existsSync(p('docs/one.txt')) && /^Moved 2 items to /.test(s.toast) && !F(s).clip);
  await T.ui('toasts-clear');
  // A drop on a folder asks which.
  await act('files-drop-on', p('docs/notes.txt'), p('made'), 'made');
  s = await T.until('a drop on a folder asks', (s) => s.workspace.menu?.items?.map((i) => i.id).join() === 'move,copy,cancel');
  t.check('worded', s?.workspace.menu.items[0].label === 'Move to \u201cmade\u201d', s?.workspace.menu.items[0]);
  await T.ui('menu-pick', 'copy');
  await T.until('Copy copies it', (s) => existsSync(p('made/notes.txt')) && existsSync(p('docs/notes.txt')) && /^Copied notes.txt/.test(s.toast));
  // The same with the pointer, onto a folder's row and onto a crumb.
  if (!row(await T.state(), p('docs/notes.txt'))) await act('files-fold', p('docs'));
  {
    const from = await drawn(p('docs/notes.txt')), to = await drawn(p('made')), [x, y] = middle(from.at), [x2, y2] = middle(to.at);
    await T.mouse('drag', x, y, { toX: x2, toY: y2, steps: 8 });
    await T.until('a row dragged onto a folder asks too', (s) => s.workspace.menu?.items?.[0]?.id === 'move');
    await T.ui('menu-pick', 'cancel');
    await T.until('Cancel leaves it', (s) => !s.workspace.menu && existsSync(p('docs/notes.txt')));
  }
  // Delete several: named, asked.
  if (!row(await T.state(), p('made/one.txt'))) await act('files-fold', p('made'));
  await T.until('made is unfolded', (s) => row(s, p('made/one.txt')) && row(s, p('made/two.txt')));
  await act('files-choose', p('made/one.txt'), p('made/two.txt'));
  await act('files-do', 'delete', p('made/one.txt'));
  s = await T.until('Delete asks first', (s) => s.dialog?.danger && s.dialog.title === 'Delete 2 files?');
  t.check('and lists them', s?.dialog.lose.length === 2, s?.dialog.lose);
  await answer(['true']);
  await T.until('then they are gone', (s) => !row(s, p('made/one.txt')) && !existsSync(p('made/two.txt')) && s.toast === 'Deleted 2 items');
  await T.ui('toasts-clear');

  // ─── Uploads, downloads (F6) ───
  await act('files-choose');
  await act('files-nav', p('docs'));
  await T.until('docs', (s) => F(s).path === p('docs') && F(s).state === 'ok');
  await act('pick-next', png);
  await act('files-upload');
  await T.until('Upload puts the picked file here', (s) => row(s, p('docs/icon-256.png')) && /^Uploaded icon-256.png/.test(s.toast));
  await T.ui('toasts-clear');
  // A taken name is asked about, the others wait for the answer; one refused stays in the band with why.
  writeFileSync(join(scratch, 'notes.txt'), 'uploaded over\n');
  writeFileSync(join(scratch, 'fresh.txt'), 'fresh\n');
  await act('files-put', join(scratch, 'notes.txt'), join(scratch, 'fresh.txt'));
  s = await T.until('a taken name is asked about', (s) => s.dialog?.title === 'Replace \u201cnotes.txt\u201d?');
  t.check('with Leave out', s?.dialog.buttons?.join() === 'Replace,Leave out,Cancel', s?.dialog.buttons);
  await answer(['true']);
  await T.until('left out: the other goes up', (s) => row(s, p('docs/fresh.txt')) && !F(s).ups.length);
  t.check('the one there is as it was', read(p('docs/notes.txt')) === 'new notes\n');
  await act('files-put', join(scratch, 'notes.txt'));
  await T.until('asked again', (s) => s.dialog?.ok === 'Replace' && s.dialog.danger);
  await answer(['true']);
  await T.until('Replace replaces', () => read(p('docs/notes.txt')) === 'uploaded over\n');
  mkdirSync(p('docs/wall'), { recursive: true });
  writeFileSync(join(scratch, 'wall'), 'a file where a folder is\n');
  await act('files-put', join(scratch, 'wall'));
  s = await T.until('one the server refuses stays, with why', (s) => F(s).ups.some((u) => u.name === 'wall' && u.state === 'failed' && u.why));
  rmSync(p('docs/wall'), { recursive: true, force: true });
  await act('files-forget');
  await T.until('dismissed', (s) => !F(s).ups.length);
  // Cancel in the middle lets the request go there: the server never has the file (the band's Cancel).
  writeFileSync(join(scratch, 'big.bin'), Buffer.alloc(600 * 1024, 7));
  await act('files-put', join(scratch, 'big.bin'));
  s = await T.until('a large one goes up a share at a time', (s) => F(s).ups.some((u) => u.name === 'big.bin' && u.state === 'run' && u.share > 0.05 && u.share < 0.9));
  await act('files-uploads-off');
  await T.until('Cancel takes its band away', (s) => !F(s).ups.length);
  await t.sleep(3000);
  t.check('and the server never had it', !existsSync(p('docs/big.bin')) && !row(await T.state(), p('docs/big.bin')));
  rmSync(join(scratch, 'saved.txt'), { force: true });
  await act('pick-next', join(scratch, 'saved.txt'));
  await act('files-download', p('docs/fresh.txt'));
  await T.until('Download saves where asked', () => existsSync(join(scratch, 'saved.txt')) && read(join(scratch, 'saved.txt')) === 'fresh\n');
  await T.until('…with its row in the client\'s one downloads tray, saved', (s) => s.downloads?.rows?.some((r) => r.name === 'fresh.txt' && r.state === 'saved'));
  await act('files-nav', P);
  await T.until('the project again', (s) => F(s).path === P && row(s, p('src')));
  await closeAll();

  // ─── A tab: read, then edited, saved, undone (F7) ───
  await act('files-open', p('src/lib.rs'));
  s = await T.until('a file opens in a tab', (s) => tab(s, p('src/lib.rs'))?.lines === 4);
  let id = tab(s || {}, p('src/lib.rs'))?.id;
  t.check('its Save off', !tab(s, p('src/lib.rs')).dirty);
  await act('files-open', p('src/lib.rs'));
  await t.sleep(300);
  t.check('opened again: the same tab', F(await T.state()).tabs.length === 1);
  await act('win-edit', id, 'pub fn add(a: i32, b: i32) -> i32 {\n    a + b + 0\n}\n');
  await T.until('an edit marks the tab', (s) => tab(s, p('src/lib.rs'))?.dirty);
  await act('win-save', id, '');
  await T.until('Save writes the file', (s) => s.toast === 'Saved lib.rs' && read(p('src/lib.rs')).includes('a + b + 0') && !tab(s, p('src/lib.rs')).dirty);
  // Changed on disk while it is edited.
  const kept = read(p('src/lib.rs'));
  await act('win-edit', id, 'mine, typed here\n');
  await T.until('typed', (s) => tab(s, p('src/lib.rs'))?.dirty);
  writeFileSync(p('src/lib.rs'), 'theirs, written on disk\n');
  await act('win-recheck', id);
  await T.until('the tab says it changed on disk', (s) => tab(s, p('src/lib.rs'))?.changed);
  await act('win-save', id, '');
  await T.until('a save asks before writing over it', (s) => s.dialog?.title === 'Save over a newer lib.rs?' && s.dialog.danger && s.dialog.ok === 'Save over it');
  await answer(['false']);
  await t.sleep(300);
  t.check('Cancel: the disk keeps its own, the tab its words', read(p('src/lib.rs')) === 'theirs, written on disk\n' && tab(await T.state(), p('src/lib.rs'))?.dirty);
  await act('win-read-again', id);
  await T.until('Read it again asks first', (s) => s.dialog?.title === 'Discard your changes?' && s.dialog.danger);
  await answer(['true']);
  await T.until('the disk\'s text, nothing to save', (s) => { const x = tab(s, p('src/lib.rs')); return x && !x.dirty && !x.changed && x.lines === 2; });
  // Not edited: a change on disk is simply read.
  writeFileSync(p('src/lib.rs'), kept);
  await act('win-recheck', id);
  await T.until('not edited: a change on disk is read', (s) => tab(s, p('src/lib.rs'))?.lines === 4);
  // Unsaved at close.
  await act('win-edit', id, 'unsaved\n');
  await T.until('typed again', (s) => tab(s, p('src/lib.rs'))?.dirty);
  await act('win-close', id);
  s = await T.until('Close asks about what is not saved', (s) => s.dialog?.buttons?.join() === 'Save and close,Discard,Cancel');
  await answer(['false']);
  t.check('Cancel keeps the tab and its words', tab(await T.state(), p('src/lib.rs'))?.dirty);
  await act('win-close', id);
  await T.until('asked again', (s) => s.dialog);
  await answer(['true']);
  await T.until('Save and close does both', (s) => !tab(s, p('src/lib.rs')) && read(p('src/lib.rs')) === 'unsaved\n');
  writeFileSync(p('src/lib.rs'), kept);

  // ─── Find and replace (F8) ───
  await act('files-open', p('src/app.js'));
  s = await T.until('app.js in a tab', (s) => tab(s, p('src/app.js'))?.state === 'text');
  id = tab(s || {}, p('src/app.js'))?.id;
  await t.sleep(400);
  await act('win-tool', id, 'find');
  await T.until('Find opens', (s) => tab(s, p('src/app.js'))?.find);
  await T.key('hello');
  await T.until('it counts what is there, capitals or not', (s) => / of 3$/.test(tab(s, p('src/app.js')).find.words));
  await act('win-find', id, 'hello', '', 'case');
  await T.until('Match case: two', (s) => / of 2$/.test(tab(s, p('src/app.js')).find.words));
  await act('win-find', id, 'h[a-z]+o', 'greet', 'case regex');
  await T.until('a regular expression', (s) => / of 2$/.test(tab(s, p('src/app.js')).find.words));
  await act('win-find-replace', id, 'all');
  await T.until('Replace all', (s) => tab(s, p('src/app.js'))?.dirty && !/ of [1-9]/.test(tab(s, p('src/app.js')).find.words));
  await act('win-save', id, '');
  await T.until('saved', () => { const x = read(p('src/app.js')); return x.includes('function greet(name)') && x.includes('"Hello, "'); });
  await T.key('Escape');
  await T.until('one Esc closes Find, not the tab', (s) => tab(s, p('src/app.js')) && !tab(s, p('src/app.js')).find);

  // ─── What is not text (F10, F11) ───
  await act('files-open', p('data/shot.png'));
  s = await T.until('a picture, fitted', (s) => tab(s, p('data/shot.png'))?.img && tab(s, p('data/shot.png')).zoom);
  await act('files-open', p('data/mark.svg'));
  await T.until('an SVG is a picture', (s) => tab(s, p('data/mark.svg'))?.img);
  await act('files-source', p('data/mark.svg'));
  await T.until('and its source is text', (s) => [...F(s).tabs, ...W(s)].some((x) => x.title === p('data/mark.svg') && x.state === 'text'));
  await act('files-open', p('data/paper.pdf'));
  await T.until('a PDF is a page', (s) => tab(s, p('data/paper.pdf'))?.page);
  await act('files-open', p('data/large.csv'));
  await T.until('too large says so, and is not read', (s) => tab(s, p('data/large.csv'))?.state === 'cannot' && /1 MB/.test(tab(s, p('data/large.csv')).why));
  await act('files-open', p('data/raw.dat'));
  await T.until('not text says so', (s) => tab(s, p('data/raw.dat'))?.state === 'cannot');
  await closeAll();
  await T.until('all closed', (s) => !F(s).tabs.length && !W(s).length);

  // ─── Windows (F9) ───
  await act('files-open', p('src/lib.rs'));
  s = await T.until('a tab', (s) => tab(s, p('src/lib.rs'))?.state === 'text');
  id = tab(s || {}, p('src/lib.rs'))?.id;
  await act('win-edit', id, 'moves with it\n');
  await act('win-undock', id);
  s = await T.until('into a window, with what was typed', (s) => { const x = win(s, p('src/lib.rs')); return x?.dirty && x.id === id && !tab(s, p('src/lib.rs')); });
  const box = async () => W(await T.state()).find((x) => x.id === id);
  let b = await box();
  await T.mouse('drag', b.x + 60, b.y + 14, { toX: b.x + 160, toY: b.y + 64, steps: 6 });
  s = await T.until('a drag by the head moves it', (s) => { const x = W(s).find((x) => x.id === id); return Math.abs(x.x - b.x - 100) < 2 && Math.abs(x.y - b.y - 50) < 2; });
  t.check('the Arrange bar shows after a drag', W(s || await T.state())[0].arrange);
  await T.until('and goes a moment later', (s) => !W(s)[0].arrange, 8000);
  for (const [e, dx, dy] of [['se', 80, 40], ['nw', -30, -20], ['e', 20, 0], ['n', 0, -10]]) {
    b = await box();
    const x = e.includes('e') ? b.x + b.w - 2 : e.includes('w') ? b.x + 2 : b.x + b.w / 2, y = e.includes('s') ? b.y + b.h - 2 : e.includes('n') ? b.y + 2 : b.y + b.h / 2;
    await T.mouse('drag', x, y, { toX: x + dx, toY: y + dy, steps: 6 });
    await T.until(`the ${e} edge resizes it`, (s) => { const n = W(s).find((x) => x.id === id); return Math.abs(n.w - b.w - Math.abs(dx)) < 3 && Math.abs(n.h - b.h - Math.abs(dy)) < 3; });
  }
  await act('win-resize', id, 'e', 0, 0, -2000, 0);
  await T.until('no narrower than it may be', (s) => { const x = W(s).find((x) => x.id === id); return x.w >= 300 && x.w <= 420; });
  await act('win-drag', id, 700, 70, 10, 400);
  await T.until('dropped at the left edge: the left half', (s) => { const x = W(s).find((x) => x.id === id); return x.x <= 8 && Math.abs(x.w - s.workspace.windowW / 2) < 12; });
  b = await box();
  await T.mouse('dblclick', b.x + 200, b.y + 14);
  await T.until('a double click on the head fills the screen', (s) => W(s).find((x) => x.id === id)?.max);
  await act('win-expand', id);
  await T.until('and back', (s) => !W(s).find((x) => x.id === id)?.max);
  await act('files-do', 'window', p('src/app.js'));
  await T.until('a second window, in front', (s) => W(s).length === 2 && win(s, p('src/app.js'))?.front);
  await act('win-arrange', 'tile');
  await T.until('Tile puts them side by side', (s) => { const l = W(s); return l[0].y === l[1].y && l[0].x !== l[1].x; });
  await T.until('the bar gone', (s) => !W(s)[0].arrange, 8000);
  // One window moved: the list under it and the other window are not drawn again.
  {
    const f = W(await T.state()).find((x) => x.front), b0 = (await T.state()).renders;
    await T.mouse('drag', f.x + 60, f.y + 14, { toX: f.x + 100, toY: f.y + 174, steps: 10 });
    await T.until('one of the two moved', (s) => Math.abs(W(s).find((x) => x.id === f.id).y - f.y) > 100);
    const a0 = (await T.state()).renders, d = Object.fromEntries(['files', 'files-list', 'files-tabs', 'files-doc', 'wins-frame', 'wins', 'workbench'].map((k) => [k, (a0[k] || 0) - (b0[k] || 0)]));
    console.log('  one window moved in 10 steps:', JSON.stringify(d));
    t.check('moving a window draws no list', d['files-list'] <= 1 && d['files-tabs'] <= 1, d);
    await T.until('the bar gone again', (s) => !W(s)[0].arrange, 8000);
  }

  // ─── Still: a tree, a file in a tab, two windows (nothing drawn for 3 s) ───
  await act('files-open', p('READ.md'));
  await T.until('a tab beside two windows', (s) => tab(s, p('READ.md'))?.state === 'text' && W(s).length === 2);
  await T.mouse('leave', 0, 0);
  await T.ui('toasts-clear');
  // (The caret in the front window blinks: the keys go to nothing.)
  await T.ui('blur');
  await T.settle();
  const r0 = (await T.state()).renders || {}, m = T.frames.mark();
  await t.sleep(3000);
  const drew = T.frames.since(m).frames, r1 = (await T.state()).renders || {};
  const moved = Object.keys(r1).filter((k) => /^(files|wins)/.test(k) && r1[k] !== r0[k]);
  t.check('still for 3 s: none of Files\' views draws', moved.length === 0, { moved, drew });
  console.log(`  ${drew} frames in those 3 s`);
  // A refresh that brings the same draws nothing either.
  await act('files-refresh');
  await t.sleep(1500);
  const r2 = (await T.state()).renders || {};
  const again = Object.keys(r2).filter((k) => /^(files|wins)/.test(k) && r2[k] !== r1[k]).map((k) => `${k} ${r1[k]} to ${r2[k]}`);
  t.check('the same answer again draws nothing', again.length === 0, again);

  // Into the tab again; Esc closes the front window only.
  await act('win-dock', id);
  await T.until('back in a tab, still typed', (s) => tab(s, p('src/lib.rs'))?.dirty && W(s).length === 1);
  await act('win-front', win(await T.state(), p('src/app.js'))?.id);
  await T.key('Escape');
  await T.until('Esc closes the front window', (s) => !W(s).length && F(s).tabs.length === 2);
  await act('win-save', id, kept);
  await T.until('put back', () => read(p('src/lib.rs')) === kept);
  await closeAll();

  // ─── From elsewhere ───
  await act('open-path', 'src/app.js:3');
  await T.until('a path from a chat opens the file at its line', (s) => [...F(s).tabs, ...W(s)].some((x) => x.title === p('src/app.js') && x.line === 3));
  await closeAll();
  await act('files-nav', p('docs'));
  await T.until('in docs', (s) => F(s).path === p('docs') && F(s).rows.length);
  writeFileSync(p('docs/made-by-claude.txt'), 'new\n');
  await T.ui('tab', 'git'); await t.sleep(300);
  await T.ui('tab', 'files');
  await T.until('shown again: the same folder, read again', (s) => F(s).path === p('docs') && row(s, p('docs/made-by-claude.txt')), 4000);
  // F13: the folder on show goes: the one above, said.
  await act('files-nav', p('made'));
  await T.until('in made', (s) => F(s).path === p('made'));
  rmSync(p('made'), { recursive: true, force: true });
  await act('files-refresh');
  s = await T.until('its folder gone: said, or the one above', (s) => F(s).path !== p('made') || F(s).state === 'error', 6000);
  await act('files-nav', P);
  await T.until('the project again', (s) => F(s).path === P && row(s, p('src')));
  // F12: above the project: looked at only.
  await act('files-up');
  s = await T.until('outside the project', (s) => F(s).inside === false && F(s).path === dirname(P));
  t.check('says so', /Outside this project/.test(F(s || await T.state()).note), F(s || {})?.note);
  await act('files-nav', P);
  await T.until('back', (s) => F(s).inside);
  rmSync(scratch, { recursive: true, force: true });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const t = await import('../lib.mjs');
  const T = await t.begin('files');
  await run(T, t);
  await T.end();
}
