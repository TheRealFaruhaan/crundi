// 3eff8fe8: a parked chat always follows the server's state, never a stale
// card. The owner's case: "Compact and resume" went through on the server but
// the pane kept its parked card, and Resume then said "This pane is not
// parked" until the client was restarted. Reproduced here by losing the
// event stream's pushes (the proxy holds /api/events: the socket and the API
// still work, as a dead stream behind a proxy would), on a stub server:
//
//   1. resumed from elsewhere while the pushes are lost, then Resume on the
//      card: refused as "not parked", and the pane is the live chat at once;
//   2. Compact and resume on the card while the pushes are lost: the pane is
//      the live chat at once, its compaction turn and replies stream in;
//   3. resumed from elsewhere with the pushes arriving: the log goes live
//      (it subscribes again by itself: before, only its own Resume did).
//
//   native-v2/tools/stub-server.sh 4460 &
//   CRUNDI_TEST_SERVER=http://localhost:4460 CRUNDI_TEST_PORT=4461 \
//     dbus-run-session -- xvfb-run -a -s "-screen 0 1440x900x24" node native-v2/test/chat-park.mjs
//   kill $(cat /tmp/crundi-devtest-4460/server.pid)
import * as t from './lib.mjs';

const T = await t.begin('chat-park', { proxy: true });
const texts = (st) => (st.entries || []).map((e) => e.text || '').join('\n');
const replies = (st) => (texts(st).match(/Reply \d+/g) || []).length;
const carded = (st) => !!st.log?.parked?.why;
const live = (st) => !st.log?.parked && st.chatState === 'idle';

await T.ui('new-chat');
await T.until('a chat pane', (st) => st.chat && st.panes?.length > 0, 30000);
await T.until('the chat is idle', (st) => st.chatState === 'idle', 30000);
const chat = (await T.state()).chat;
await T.ui('send', 'first message');
await T.until('its reply', (st) => replies(st) >= 1 && st.chatState === 'idle', 60000);

const park = async (what) => {
  const r = await T.api.http('POST', `/api/panes/${chat}/park`, {});
  t.check(`${what}: the server parks the chat`, r.body?.ok, r.body);
  await T.until(`${what}: the parked card`, carded, 20000);
};
const fromElsewhere = async (what, mode = 'resume') => {
  const r = await T.api.http('POST', `/api/panes/${chat}/resume`, { mode });
  t.check(`${what}: resumed from another client`, r.body?.ok && r.body.id === chat, r.body);
};
// The pane is the live chat: a message from elsewhere and its reply stream in.
const isLive = async (what) => {
  await T.until(`${what}: the card is gone, the chat live`, live, 30000);
  const n = replies(await T.state());
  const tag = `ping ${what.replace(/\W+/g, ' ').trim()}`;
  await T.api.http('POST', `/api/ui-sessions/${chat}/send`, { text: tag });
  await T.until(`${what}: a message from elsewhere shows live`, (st) => texts(st).includes(tag), 30000);
  await T.until(`${what}: …and its reply streams in`, (st) => replies(st) > n && st.chatState === 'idle', 60000);
};

// ─── 1: the pushes lost, resumed elsewhere, then Resume on the stale card ───
await park('1');
t.check('1: the event stream is held', T.proxy.hold('GET /api/events') >= 1);
await fromElsewhere('1');
await t.sleep(2500);
t.check('1: the client missed the push (the stale card, as the owner saw it)', carded(await T.state()), (await T.state()).log?.parked);
await T.ui('park-resume', 'resume');
await isLive('1 (refused as not parked)');
t.check('1: no "not parked" toast once the pane follows the server', !/not parked/i.test((await T.state()).toast || ''), (await T.state()).toast);
T.proxy.hold();

// ─── 2: Compact and resume while the pushes are lost ───
await park('2');
T.proxy.hold('GET /api/events');
await T.ui('park-resume', 'compact');
await T.until('2: compact and resume: the card is gone at the server\'s answer', (st) => !st.log?.parked, 30000);
await T.until('2: …the compaction turn ends', (st) => st.chatState === 'idle', 60000);
await isLive('2 (compact and resume)');
T.proxy.hold();

// ─── 3: resumed elsewhere, pushes arriving: the log subscribes again ───
await park('3');
await fromElsewhere('3');
await isLive('3 (resumed elsewhere)');
t.check('the same chat throughout', (await T.state()).chat === chat);

// ─── Idle: nothing drawn ───
await T.settle();
const m = T.frames.mark();
await t.sleep(4000);
t.check('idle: no frames for 4 s', T.frames.since(m).frames === 0, T.frames.since(m));
await T.end();
