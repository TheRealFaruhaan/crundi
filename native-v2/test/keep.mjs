// Projects kept live (docs/build/redesign-8-2.md 7): a switch keeps the
// project left's chats (store, stream, rows); hidden, a chat follows its
// stream without cutting rows; back, it is there as it was at once, and what
// came meanwhile is cut once. Its panel goes from the workbench while away.
// The workbench of a kept project is kept as it stands (the same panels, the
// focused one), and its terminal follows its output, quiet while hidden.
//
// Run as test/lib.mjs's header says (a FRESH stub server each run):
//   CRUNDI_TEST_SERVER=http://localhost:4880 CRUNDI_TEST_PORT=4881 NATIVE_BIN=… \
//     dbus-run-session -- xvfb-run -a -s "-screen 0 1440x900x24" node native-v2/test/keep.mjs

import * as t from './lib.mjs';

const T = await t.begin('keep');
const p2 = await T.api.http('POST', '/api/projects', { alias: 'other', name: 'Other', path: `${T.projDir}-other`, create: true });
t.check('a second project', p2.status < 300, p2.body);
const held = (s, id) => s.chatStores?.find((c) => c.id === id);

await T.ui('select-project', 'demo');
await T.until('demo open', (s) => s.project === 'demo');
await T.ui('new-chat');
const s0 = await T.until('a chat in demo, its pane focused', (s) => s.chat && s.panes?.includes(`live:${s.chat}`), 30000);
const chat = s0?.chat;
await T.ui('send', 'Reply with the word one.');
await T.until('its reply', (s) => s.entries?.some((e) => e.kind === 'assistant'), 60000);
await T.until('idle again', (s) => s.chatState === 'idle', 120000);
const before = held(await T.state(), chat);
t.check('shown in its project', before?.shown === true, before);

// Away: the chat stays held, hidden; its pane is not on the workbench.
await T.ui('select-project', 'other');
const away = await T.until('the other project open', (s) => s.project === 'other');
t.check('the chat left is held, hidden', held(away, chat)?.shown === false, away?.chatStores);
t.check('its pane is not on this workbench', !away?.panes?.includes(`live:${chat}`), away?.panes);

// A message to it while away: the hidden store follows (its batches) and cuts no rows.
const r0 = (await T.state()).renders || {};
const sent = await T.api.http('POST', `/api/ui-sessions/${chat}/send`, { text: 'Reply with the word two.' });
t.check('a message sent to it from elsewhere', sent.status < 300, sent.body);
const followed = await T.until('the hidden chat follows its stream', (s) => (held(s, chat)?.batches ?? 0) > before.batches && held(s, chat)?.shown === false, 60000);
// (Its reply streams in: some seconds for the stub's.)
await t.sleep(4000);
const hidden = held(await T.state(), chat);
const r1 = (await T.state()).renders || {};
// (Only a chat pane draws these: none is on this project's workbench.)
const drew = ['log', 'composer'].filter((k) => (r1[k] ?? 0) !== (r0[k] ?? 0));
t.check('silent while hidden: its log and composer draw nothing', drew.length === 0, { drew, r0: { log: r0.log, composer: r0.composer }, r1: { log: r1.log, composer: r1.composer } });
t.check('no rows cut while hidden', hidden?.rows === before.rows, { before, hidden, followed: held(followed ?? {}, chat) });

// Back: the same store (its batches went on, never from 1), shown, what came cut once, its pane placed again.
await T.ui('select-project', 'demo');
const back = await T.until('demo again, its chat placed', (s) => s.project === 'demo' && s.panes?.includes(`live:${chat}`), 5000);
const b = held(back ?? {}, chat);
t.check('the same store, shown', b?.shown === true && b.batches >= hidden.batches, b);
t.check('what came while away is in its rows', (b?.rows ?? 0) > before.rows, { before, back: b });

// The workbench of a kept project stays as it stands (P2d): its panels'
// frames (no new views), the focused one; a terminal there stays alive and
// quiet: it follows its output while hidden, draws nothing, and its caret stops.
await T.ui('add-pane', 'terminal');
await T.until('a launcher beside the chat', (s) => s.panes?.some((k) => k.startsWith('pend:')));
await T.ui('workspace:launch', '', 'shell');
const st = await T.until('an Empty shell in its place', (s) => s.panes?.some((k) => k.startsWith('term:')), 30000);
const term = st?.panes.find((k) => k.startsWith('term:'));
const TS = (s) => s.workspace?.terms?.find((x) => x.key === term);
await T.until('its prompt', (s) => TS(s)?.screen?.some((l) => /\$\s*$/.test(l)), 20000);
await T.ui('pane-focus', `live:${chat}`);
const here = await T.until('the chat is the focused panel', (s) => s.focusedPane === `live:${chat}`);
await T.ui('workspace:term-send', term, 'sleep 2; echo while-away');
await T.ui('workspace:term-focus', term);
await T.until('the terminal has the keys: its caret blinks', (s) => TS(s)?.blinking === true, 4000);
const ids = here?.paneIds || {};
const b0 = TS(await T.state())?.batches ?? 0;
await T.ui('select-project', 'other');
await T.until('away again', (s) => s.project === 'other');
const q0 = (await T.state()).renders || {};
const awayT = await T.until('hidden, the terminal follows its output (it stays subscribed)', (s) => (TS(s)?.batches ?? 0) > b0 && TS(s)?.screen?.some((l) => l.trim() === 'while-away'), 15000);
t.check('…its caret stopped', TS(awayT ?? {})?.blinking === false, TS(awayT ?? {}));
await t.sleep(1500);
const q1 = (await T.state()).renders || {};
const tdrew = ['term-screen', 'term-cursor', 'term-input', 'term-line'].filter((k) => (q1[k] ?? 0) !== (q0[k] ?? 0));
t.check('…and draws nothing while hidden', tdrew.length === 0, { tdrew, q0, q1 });
await T.ui('select-project', 'demo');
const back2 = await T.until('demo again', (s) => s.project === 'demo' && s.panes?.includes(term) && s.panes.includes(`live:${chat}`), 5000);
const same = Object.keys(ids).filter((k) => back2?.paneIds?.[k] === ids[k]);
t.check('the same panels, not made again', Object.keys(ids).length >= 2 && same.length === Object.keys(ids).length, { ids, back: back2?.paneIds });
t.check('the focused panel is where it was', back2?.focusedPane === `live:${chat}`, back2?.focusedPane);
t.check('the terminal shows what came while away at once', TS(back2 ?? {})?.screen?.some((l) => l.trim() === 'while-away'), TS(back2 ?? {})?.screen);

await T.end();
