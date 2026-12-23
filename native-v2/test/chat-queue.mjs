// fd291355: a message sent while Claude works is held once, in the
// "Sending · not read yet" box, by the server's id: through the race of the
// CLI's queued-state and the send's answer, a reconnect and the history it
// replays; take-back (↑) takes exactly that message back; one that is left
// reaches Claude once. On a stub server, whose Claude holds messages written
// during a turn as Claude Code does (queued, cancel_async_message, read at
// the turn's end: tools/claude-stub.mjs).
//
//   native-v2/tools/stub-server.sh 4462 &
//   CRUNDI_TEST_SERVER=http://localhost:4462 CRUNDI_TEST_PORT=4463 \
//     dbus-run-session -- xvfb-run -a -s "-screen 0 1440x900x24" node native-v2/test/chat-queue.mjs
//   kill $(cat /tmp/crundi-devtest-4462/server.pid)
import * as t from './lib.mjs';

const T = await t.begin('chat-queue', { proxy: true });
const C = async () => (await T.state()).composer || {};
const users = (st, text) => (st.entries || []).filter((e) => e.kind === 'user' && (e.text || '').replace(/^​/, '') === text).length;

await T.ui('new-chat');
await T.until('a chat pane, idle', (st) => st.chat && st.chatState === 'idle', 30000);

// A long turn (about 45 s), so the queue outlasts a reconnect.
await T.ui('composer-text', 'Take your time and explain how a hash map works.');
await T.ui('composer-send');
await T.until('Claude works', (st) => st.composer?.state === 'working', 30000);

// ─── One send, one line ───
await T.ui('composer-text', 'queued one');
await T.ui('composer-send');
await T.until('handed over: the CLI holds it, it can be taken back', (st) => st.composer?.qSentKind === 'recallable', 20000);
await t.sleep(1500);
let c = await C();
t.check('one send shows one line (the queued-state and the answer, either order)', c.qSent === 'queued one', c.qSent);
await T.snap('chat-queue', 'one-line');

// ─── A reconnect: the history replays the server's pendingInjections ───
const connects = (await T.state()).live?.connects || 0;
t.check('the live link is frozen (a network that died under it)', T.proxy.freeze() >= 1);
await T.until('reconnected after the silence', (st) => (st.live?.connects || 0) > connects && st.online, 45000);
await t.sleep(2000);
c = await C();
t.check('after the reconnect and its replay: still one line', c.qSent === 'queued one' && c.qSentKind === 'recallable', c);
t.check('…while Claude still works', c.state === 'working', c.state);

// ─── Take-back: exactly that one ───
await T.ui('take-back');
c = (await T.until('taken back: once in the box, no drawer', (st) => st.composer?.qSent === '' && st.composer?.text === 'queued one', 15000))?.composer || await C();
t.check('the box holds it once (not twice)', c.text === 'queued one', c.text);
await T.ui('composer-text', '');

// ─── One that is left reaches Claude once ───
await T.ui('composer-text', 'keep this one');
await T.ui('composer-send');
await T.until('the second is handed over, one line', (st) => st.composer?.qSent === 'keep this one' && st.composer?.qSentKind === 'recallable', 20000);
await T.until('the turn ends and Claude reads it', (st) => users(st, 'keep this one') >= 1, 90000);
await T.until('…and answers it, then idle', (st) => st.chatState === 'idle' && st.composer?.qSent === '', 60000);
await t.sleep(1000);
const st = await T.state();
t.check('Claude got it once (one user entry)', users(st, 'keep this one') === 1, (st.entries || []).filter((e) => e.kind === 'user').map((e) => e.text));
t.check('the one taken back never reached Claude', users(st, 'queued one') === 0, (st.entries || []).filter((e) => e.kind === 'user').map((e) => e.text));

await T.settle();
const m = T.frames.mark();
await t.sleep(4000);
t.check('idle: no frames for 4 s', T.frames.since(m).frames === 0, T.frames.since(m));
await T.end();
