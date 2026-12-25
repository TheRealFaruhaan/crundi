// Parked panes (docs/build/redesign-8-2.md 10, P2e; the web's mountParked,
// parkedDraw, parkedPeek, parkedResume and the chooser), end to end against
// a fresh test server:
//
//   1. a chat put away: the card (why, when, what, its actions, Peek), the
//      composer shut, a drop there says to resume first;
//   2. Peek: the transcript whole, the composer, the strip; Hide;
//      a send in Peek resumes the chat first and then goes;
//   3. Compact and resume, and New session, from the card;
//   4. a refusal: the server's words in the card, Dismiss;
//   5. a parked terminal: its pane in the live pane's place, the card,
//      its last screen behind it, Resume gives the live terminal back there;
//   6. the chooser: Open Chat with the earlier conversation, New session;
//   7. idle, parked: nothing drawn.
//
// How to run it: test/lib.mjs (a fresh bare test server, under Xvfb):
//   CRUNDI_TEST_SERVER=… dbus-run-session -- xvfb-run -a -s "-screen 0 1440x900x24" node native-v2/test/parked.mjs

import * as t from './lib.mjs';

const T = await t.begin('parked');
const texts = (st) => (st.entries || []).map((e) => e.text || '').join('\n');
const replies = (st) => (texts(st).match(/Reply \d+/g) || []).length;
const PK = (st) => st.log?.parked;
const snap = (f) => T.snap('parked', f);

await T.ui('new-chat');
await T.until('a chat pane', (st) => st.chat && st.panes?.length > 0, 30000);
await T.until('the chat is idle', (st) => st.chatState === 'idle', 30000);
let chat = (await T.state()).chat;
await T.ui('send', 'first message');
await T.until('its reply', (st) => replies(st) >= 1 && st.chatState === 'idle', 60000);

const park = async (what, id = chat) => {
  const r = await T.api.http('POST', `/api/panes/${id}/park`, {});
  t.check(`${what}: the server parks it`, r.body?.ok, r.body);
};

// ─── 1: the card ───
await park('1');
let s = await T.until('1: the parked card, the composer shut', (st) => PK(st)?.why && PK(st).hidesComposer, 20000);
t.check('1: why in the card\'s words', PK(s).why === 'Closed', PK(s));
t.check('1: when is worked out when drawn', PK(s).when === 'just now', PK(s));
t.check('1: what Resume does', PK(s).what === 'Resume picks up this conversation', PK(s));
t.check('1: Resume, Compact and resume, New session; Resume primary (short)', JSON.stringify(PK(s).actions) === '["resume","compact","new"]' && PK(s).primary === 'resume', PK(s));
// Its head (the web's headHtmlParked): why as the kind's word, the hollow dot alone, × closes it for good.
s = await T.until('1: the head says why as its kind', (st) => st.headProps?.[`live:${chat}`]?.parked != null, 10000);
{
  const hp = s.headProps[`live:${chat}`];
  t.check('1: the head: "Closed" as its kind, no state word, the dot\'s tip says why', hp.kind === 'Closed' && hp.state === '' && /Closed/.test(hp.parked || ''), hp);
  t.check('1: …its × "Close this pane for good"', hp.closeTip === 'Close this pane for good', hp);
  t.check('1: …no tools: no Text size (the web\'s headHtmlParked)', !hp.size && hp.secrets == null, hp);
  t.check('1: …no composer rows in its "…" (Scheduled messages, Enter sends)', !hp.more.some((r) => r.label === 'Scheduled messages' || r.label === 'Enter sends'), hp.more);
}
s = await T.until('1: the transcript is in behind (Peek offered, no ghost lines)', (st) => PK(st)?.canPeek && !PK(st).ghost, 20000);
t.check('1: the card whole in a tall pane', PK(s).variant === 0, PK(s));
await snap('parked-card');

// ─── 2: Peek, Hide, a send in Peek ───
await T.ui('peek', 'on');
s = await T.until('2: Peek: the composer shows, the strip says why and when', (st) => PK(st)?.peek && !PK(st).hidesComposer, 10000);
t.check('2: the strip\'s words', PK(s).strip === 'Closed · just now', PK(s));
await snap('peek');
await T.ui('peek', 'off');
await T.until('2: Hide: the card again', (st) => PK(st) && !PK(st).peek && PK(st).hidesComposer, 10000);
await T.ui('peek', 'on');
await T.until('2: Peek again', (st) => PK(st)?.peek, 10000);
const n = replies(await T.state());
await T.ui('send', 'sent while peeking');
await T.until('2: the send resumed the chat: the card is gone', (st) => !PK(st), 30000);
await T.until('2: …and the message went, its reply streams in', (st) => texts(st).includes('sent while peeking') && replies(st) > n && st.chatState === 'idle', 60000);
t.check('2: the same chat', (await T.state()).chat === chat);

// ─── 3: Compact and resume; New session ───
await park('3a');
await T.until('3: parked again', (st) => PK(st)?.why, 20000);
await T.ui('park-resume', 'compact');
await T.until('3: Compact and resume: live again', (st) => !PK(st), 30000);
await T.until('3: …the compaction turn ends', (st) => st.chatState === 'idle', 60000);
await park('3b');
await T.until('3: parked again', (st) => PK(st)?.why, 20000);
await T.ui('park-resume', 'new');
await T.until('3: New session: live again, in the same pane', (st) => !PK(st) && st.panes?.includes(`live:${st.chat}`), 30000);
chat = (await T.state()).chat;

// ─── 4: a refusal in the card ───
await park('4');
await T.until('4: parked again', (st) => PK(st)?.why, 20000);
await T.ui('stub', 'resume', JSON.stringify({ ok: false, error: 'Project "demo" no longer exists' }));
await T.ui('park-resume', 'resume');
s = await T.until('4: refused: the server\'s words in the card, nothing busy', (st) => PK(st)?.error && !PK(st).busy, 10000);
t.check('4: its words', PK(s).error === 'Project "demo" no longer exists', PK(s));
await snap('parked-refused');
await T.ui('park-dismiss');
await T.until('4: Dismiss: the words go', (st) => PK(st) && !PK(st).error, 5000);
await T.ui('park-resume', 'resume');
await T.until('4: Resume then: live', (st) => !PK(st), 30000);

// ─── 5: a parked terminal ───
await T.ui('tab', 'workbench');
const made = await T.api.http('POST', '/api/terminals/create', { project: 'demo', shell: true });
t.check('5: the server makes a shell', made.body?.id, made.body);
const tid = made.body.id;
const tkey = `term:${tid}`;
s = await T.until('5: its pane in the workbench', (st) => st.panes?.includes(tkey), 30000);
const leafOf = (st, key) => (st.leaves || []).find((l) => l.key === key)?.id;
const leaf = leafOf(s, tkey);
await T.ui('workspace:term-send', tkey, 'echo parked-screen-$((40+2))');
await T.until('5: its output', (st) => st.workspace?.terms?.find((x) => x.key === tkey)?.screen.some((l) => l.trim() === 'parked-screen-42'), 20000);
await park('5', tid);
s = await T.until('5: its pane is the parked one, in the same place', (st) => st.panes?.includes(`park:${tid}`) && !st.panes.includes(tkey), 20000);
t.check('5: the same leaf', leafOf(s, `park:${tid}`) === leaf, { leaf, now: leafOf(s, `park:${tid}`), leaves: s.leaves });
const tp = (st) => (st.parkedPanes || []).find((p) => p.key === `park:${tid}`);
s = await T.until('5: the card and its last screen behind it', (st) => tp(st)?.why && tp(st).screen, 20000);
t.check('5: a shell: Resume alone, a new shell', JSON.stringify(tp(s).actions) === '["resume"]' && tp(s).what === 'Resume opens a new shell in the same folder', tp(s));
await snap('parked-terminal');
await T.ui('park-term', tid, 'resume');
s = await T.until('5: Resume: the live terminal back in the same place', (st) => st.panes?.some((k) => k.startsWith('term:')) && !st.panes.includes(`park:${tid}`), 30000);
const back = s.panes.find((k) => k.startsWith('term:'));
t.check('5: in the same leaf', leafOf(s, back) === leaf, { leaf, now: leafOf(s, back) });

// ─── 6: the chooser ───
await T.ui('resume-open');
s = await T.until('6: the chooser with the earlier conversations', (st) => st.log?.resume?.picker?.rows?.length > 0 || st.log?.resume?.chosen, 20000);
const pick = s.log?.resume?.picker;
if (pick) {
  t.check('6: Open Chat', pick.heading === 'Open Chat', pick);
  t.check('6: a row\'s second line "1a2b3c4d · when"', /^[0-9a-f]{8} · /.test(pick.rows[0].sub), pick.rows[0]);
  await snap('chooser');
  await T.ui('resume-new');
  await T.until('6: New session answers "new"', (st) => st.log?.resume?.chosen?.mode === 'new' && !st.log.resume.picker, 10000);
}

// ─── 7: idle, parked: nothing drawn ───
// The chat's pane again (the shell's took the focus in 5), as a person
// clicks in it.
s = await T.state();
const cl = (s.leaves || []).find((l) => l.key === `live:${chat}`);
t.check('7: the chat\'s pane is there', cl, s.leaves);
await T.mouse('click', cl.x + cl.w / 2, cl.y + cl.h / 2);
await T.until('7: the chat\'s pane has the focus', (st) => st.focusedPane === `live:${chat}`, 10000);
await park('7');
await T.until('7: parked', (st) => PK(st)?.why, 20000);
await T.settle();
const m = T.frames.mark();
await t.sleep(4000);
t.check('7: idle with a parked card: no frames for 4 s', T.frames.since(m).frames === 0, T.frames.since(m));
await T.end();
