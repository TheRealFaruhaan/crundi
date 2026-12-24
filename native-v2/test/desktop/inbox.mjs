// ─── The Inbox and notifications (native-gpui/test/desktop.mjs's section) ───
// A message to the owner (send_message_to_user, as a chat calls it): the
// sidebar's count, this PC's notification, the Inbox page with its thread,
// read on opening, a new message live, a message and a thread deleted (both
// asked first). v2: a live inbox event re-renders the inbox's views alone;
// idle on the Inbox draws no frames; a notification's click goes to its chat.
// Redesign 8 (P2h): Copy has the whole message; what is chosen stays through
// an event; a message is read only when one looks at it; the older pages stay
// when a new message comes; a message's link reads back to it; one screen at a
// time under 760; a run of messages, its keys and its thumb.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

/** The server's tools, as a chat calls them (/api/mcp/call with the internal key). */
function mcpOf(T) {
  const KEY = readFileSync(`/tmp/crundi-devtest-${new URL(T.SERVER).port}/data/.api-key`, 'utf8').trim();
  const unwrap = (r) => {
    if (!r || !Array.isArray(r.content)) return r;
    const txt = r.content.find((c) => c.type === 'text');
    let o = {};
    try { o = JSON.parse(txt?.text || '{}'); } catch { o = { text: txt?.text }; }
    return { ok: r.ok, ...o };
  };
  return (tool, args = {}) => fetch(T.SERVER + '/api/mcp/call', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Api-Key': KEY }, body: JSON.stringify({ tool, args: { alias: 'demo', ...args } }) })
    .then((r) => r.json()).then(unwrap).catch((e) => ({ ok: false, error: String(e) }));
}

const INBOX_VIEWS = ['inbox', 'inbox-head', 'inbox-threads', 'inbox-conv'];
/** The views drawn between two states' render counts. */
const drawn = (r0, r1) => Object.fromEntries(Object.keys(r1 || {}).map((k) => [k, r1[k] - ((r0 || {})[k] || 0)]).filter(([, n]) => n > 0));

const box = (p) => p.areas?.desktop?.inbox || {};
const BUILD = 'The build finished: 12 tests passed.', MORE = 'All of **them** ran in the `demo` folder.';

export async function run(T, t) {
  const D = T.D;
  const mcp = mcpOf(T);
  const press = async (words) => { const f = await T.ui('find', words); if (f?.ok) await T.mouse('click', f.x + f.w / 2, f.y + f.h / 2); return !!f?.ok; };
  if (D(await T.state()).drawer?.open) {
    await T.act('browser');
    await T.until('the Browser button closes the drawer again', (p) => !D(p).drawer.open);
  }
  await T.until('the inbox loads', (p) => box(p).state === 'ok');
  let r = await mcp('send_message_to_user', { message: `${BUILD}\n\n${MORE}` });
  t.check('a message to the owner', r.ok !== false, r);
  const first = r.inboxId;
  await T.until('the sidebar counts it', (p) => box(p).unread >= 1);
  await T.until('…and this PC shows a notification', (p) => (D(p).notifications || []).some((n) => /build finished/.test(n.body)), 10000);
  await T.act('inbox');
  let p = await T.until('the sidebar\'s Inbox opens the Inbox page with its thread', (p) => p.tab === 'inbox' && box(p).threads.length >= 1);
  await t.sleep(300);
  t.check('…Mark all read is there, as something is unread', (await T.ui('find', 'Mark all read')).ok === true);
  await T.snap('desktop', 'inbox-list');
  const th = box(p).threads[0].key;
  await T.act('inbox-open', th);
  p = await T.until('opening a thread shows its messages and reads them', (p) => box(p).open === th && box(p).items.length >= 1 && box(p).unread === 0);
  t.check('…a new one keeps its dot while the thread is open', box(p).items[0].fresh === true, box(p).items[0]);
  await t.sleep(300);
  t.check('…and Mark all read is gone', (await T.ui('find', 'Mark all read')).ok !== true);
  await T.snap('desktop', 'inbox-thread');

  // Copy: all of it, the title first, no marks of Markdown.
  t.check('a message has Copy', await press('Copy'));
  await T.until('…which copies its title and its words', (p) => p.clipboard === `${BUILD}\n\nAll of them ran in the demo folder.` || p.clipboard === `${BUILD}\nAll of them ran in the demo folder.`, 3000);

  // v2: idle on the Inbox: no frames, no pumps (once the window has settled: F70).
  // (The updater's first look, 8 s after the start, is one pump: it is let by.)
  await T.ui('toasts-clear');
  await t.sleep(4500);
  await T.settle();
  let s0 = await T.state();
  let m = T.frames.mark();
  await t.sleep(3000);
  let s1 = await T.state();
  t.check('idle on the Inbox: no frames', T.frames.since(m).frames === 0, T.frames.since(m));
  t.check('…no view drawn', Object.keys(drawn(s0.renders, s1.renders)).length === 0, drawn(s0.renders, s1.renders));
  t.check('…and the area\'s pump sleeps', D(s1).pumps === D(s0).pumps, { before: D(s0).pumps, after: D(s1).pumps, due: D(s1).due, why: (D(s1).pumpWhy || []).slice(-Math.max(1, D(s1).pumps - D(s0).pumps)), hidden: D(s1).hidden });

  // The words can be chosen, and stay so through what comes.
  const words = await T.ui('find', 'All of them ran in the demo folder.');
  t.check('its words are on the screen', words.ok === true, words);
  if (words.ok) await T.mouse('drag', words.x + 1, words.y + 5, { toX: words.x + words.w - 2, toY: words.y + words.h - 4 });

  // v2: a live event re-renders the inbox's views and nothing else.
  await t.sleep(300);
  s0 = await T.state();
  r = await mcp('send_message_to_user', { message: 'A second one.' });
  p = await T.until('a new message lands in the open thread live', (p) => box(p).items.length >= 2);
  await t.sleep(600);
  s1 = await T.state();
  const d = drawn(s0.renders, s1.renders);
  // (The sidebar redraws too for its Inbox count, the web's ibxBadge: up with
  // the new message, down again as the open thread reads it; at most twice.
  // The top bar shows the message's first line for 3.5 s, once: test/shell.mjs, Q9a.)
  t.check('…redrawing the inbox\'s views alone (and the sidebar\'s count)', Object.keys(d).length > 0 && Object.keys(d).every((k) => INBOX_VIEWS.includes(k) || (k === 'sidebar' && d[k] <= 2) || (k === 'top-bar' && d[k] <= 1)), d);
  t.check('…the head and the thread list stay cached for the conversation\'s change', !d['inbox-head'] || d['inbox-head'] <= 2, d);
  t.check('…and it is read, as one looks at it', box(s1).unread === 0, box(s1).unread);
  await T.key('c', ['ctrl']);
  await T.until('what was chosen before it came is still chosen', (p) => p.clipboard === 'All of them ran in the demo folder.', 3000);

  // Read only when one looks at it.
  await T.ui('tab', 'workbench');
  await mcp('send_message_to_user', { message: 'A third one.' });
  await T.until('one that comes while another tab is in front is counted', (p) => box(p).unread === 1);
  await t.sleep(900);
  t.check('…and stays unread, though its thread is the open one', box(await T.state()).unread === 1);
  await T.ui('tab', 'inbox');
  await T.until('back on the tab, it is read', (p) => box(p).unread === 0 && box(p).items.length === 3);

  // A notification's click: the window to the front, its chat's pane (the
  // gdbus monitor's path; no notification daemon on the run's bus).
  await T.act('notify-click', '');
  t.check('a click on a notification with no chat keeps the page', (await T.state()).tab === 'inbox');

  // A picture and a file: the picture opens in the viewer, the file is downloaded.
  {
    const dot = '/tmp/crundi-inbox-dot.png', to = `${T.OUT}/inbox-saved.txt`;
    writeFileSync(dot, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
    execFileSync('convert', [dot, '-resize', '320x160!', dot]);
    writeFileSync('/tmp/crundi-inbox-notes.txt', 'five lines\n');
    rmSync(to, { force: true });
    t.check('a picture and a file to the owner', (await mcp('send_photo_to_user', { path: dot, caption: 'The dot' })).ok && (await mcp('send_file_to_user', { path: '/tmp/crundi-inbox-notes.txt' })).ok);
    await T.until('they come, and the picture is drawn', (p) => box(p).items.length === 5 && box(p).pics === 1);
    await t.sleep(500);
    await T.snap('desktop', 'inbox-media');
    const cap = await T.ui('find', 'The dot');
    await T.mouse('click', cap.x + 60, cap.y + 90);
    await T.until('a press on it opens it in the viewer', (p) => p.mediaArea?.viewer?.name === 'crundi-inbox-dot.png' && p.mediaArea.viewer.stage === 'picture', 5000);
    await T.key('Escape');
    await T.until('…and Escape closes that', (p) => !p.mediaArea?.viewer);
    await T.ui('pick-next', to);
    // (The file's box in the next message; its name is in the top bar and the list too.)
    await T.mouse('click', cap.x + 60, cap.y + 281);
    await T.until('a press on the file saves it', () => existsSync(to) && readFileSync(to, 'utf8') === 'five lines\n', 5000);
    for (const x of [dot, '/tmp/crundi-inbox-notes.txt', to]) rmSync(x, { force: true });
  }

  // A row's menu: what can be done with its conversation, without opening it.
  await T.ui('tab', 'workbench');
  await mcp('send_message_to_user', { message: 'A sixth one.' });
  await T.until('one more is unread', (p) => box(p).unread === 1);
  await T.ui('tab', 'inbox');
  await T.until('it is read again', (p) => box(p).unread === 0);
  await t.sleep(300);
  await T.mouse('click', 327, 165);
  await t.sleep(400);
  t.check('its row\'s "…" has Delete, and no Mark read when nothing is new', (await T.ui('find', 'Delete')).ok === true && (await T.ui('find', 'Mark read')).ok !== true);
  await T.snap('desktop', 'inbox-menu');
  await T.key('Escape');

  // Pages: a hundred at a time, the newest first.
  for (let i = 0; i < 220; i += 10) await Promise.all(Array.from({ length: 10 }, (_, j) => mcp('send_message_to_user', { message: `Line ${i + j + 1}` })));
  await T.until('226 messages: the thread counts them', (p) => box(p).threads.find((x) => x.key === th)?.count === 226);
  await T.mouse('click', 200, 165);
  p = await T.until('a press on its row: it opens at the newest page, at its end', (p) => box(p).items.length === 100 && box(p).more && box(p).following);
  const { w: W, h: H } = p.window;
  await t.sleep(300);
  // (Line 220 is in the top bar too, for its 3.5 s.)
  await T.key('Home');
  await t.sleep(300);
  t.check('…and its keys move it: Home to the oldest there is', (await T.ui('find', 'Line 121')).ok === true && (await T.ui('find', 'Line 219')).ok !== true);
  await T.key('End');
  await t.sleep(300);
  t.check('…End to the newest', (await T.ui('find', 'Line 219')).ok === true);
  await T.mouse('wheel', W * 0.6, H / 2, { dy: 40000 });
  await t.sleep(400);
  await T.snap('desktop', 'inbox-older');
  t.check('at its top is Show older', await press('Show older'));
  p = await T.until('…which brings the page before it', (p) => box(p).items.length === 200);
  await t.sleep(400);
  const kept = box(p).items[99].title;
  const at = await T.ui('find', kept);
  t.check('…and what was at the top stays in sight', at.ok === true, { kept, at });
  await mcp('send_message_to_user', { message: 'One more' });
  p = await T.until('a new message comes: the older page stays', (p) => box(p).items.length === 201);
  await t.sleep(400);
  const now = await T.ui('find', kept);
  t.check('…and nothing moves under the reader', now.ok === true && Math.abs(now.y - at.y) < 1.5, { at, now });
  await T.act('inbox-open', `#inbox/${first}`);
  p = await T.until('a message\'s own link reads back to it', (p) => box(p).mark === first && box(p).items.length === 227 && !box(p).more);
  await t.sleep(400);
  t.check('…and shows it', (await T.ui('find', BUILD)).ok === true);
  await T.snap('desktop', 'inbox-link');

  // One screen at a time.
  await T.d.send({ cmd: 'resize', w: 700, h: 800 });
  await T.until('under 760 a conversation stands alone', (p) => box(p).beside === false && box(p).open === th);
  await t.sleep(300);
  t.check('…with Back', await press('Back'));
  await T.until('…to the list', (p) => box(p).open === '');
  await T.act('inbox-open', th);
  await T.until('it opens again', (p) => box(p).got);
  await t.sleep(300);
  await T.key('Escape');
  await T.until('Escape goes back too', (p) => box(p).open === '');
  await T.d.send({ cmd: 'resize', w: 1440, h: 900 });
  await T.until('wide again, both stand side by side', (p) => box(p).beside === true);
  await T.act('inbox-open', th);
  await T.until('and it opens', (p) => box(p).got && box(p).items.length === 100);

  const id = box(await T.state()).items[0].id;
  await T.act('inbox-delete', id);
  await T.until('a message\'s Delete asks first', (p) => /Delete this message/.test(p.dialog?.title || ''));
  await T.ui('dialog-answer', 'false', '');
  await T.until('…Cancel keeps it', (p) => !p.dialog && box(p).items.some((x) => x.id === id));
  await T.act('inbox-delete', id);
  await T.until('…asked again', (p) => p.dialog);
  await T.ui('dialog-answer', 'true');
  await T.until('…and Delete deletes it', (p) => !p.dialog && !box(p).items.some((x) => x.id === id));
  await T.act('inbox-delete-thread');
  await T.until('a thread\'s Delete asks first', (p) => /Delete this conversation/.test(p.dialog?.title || ''));
  await T.ui('dialog-answer', 'true');
  await T.until('…and deletes it', (p) => !box(p).threads.some((x) => x.key === th) && box(p).open === '');
  await T.snap('desktop', 'inbox-empty');
  await T.ui('tab', 'workbench');
}
