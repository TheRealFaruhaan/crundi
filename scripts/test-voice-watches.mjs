// Cru's watched chats (voice/watches.js): a follow lasts every turn, survives a
// restart (on disk) and a re-watch without follow; only unwatch ends it.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWatchStore } from '../src/voice/watches.js';
import { makeActionTools, createPending } from '../src/voice/actions.js';

const dir = mkdtempSync(join(tmpdir(), 'crundi-watches-'));
const file = join(dir, 'voice-watches.json');
try {
  const s = createWatchStore({ file });
  // A one-turn watch ends with the turn.
  s.watch('a', 'Once', 'p');
  assert.equal(s.turnEnded('a').title, 'Once');
  assert.equal(s.has('a'), false);
  assert.equal(s.turnEnded('a'), null);

  // A follow reports on every turn.
  s.watch('f', 'Viber-api Docker', 'viber-api-linux', { follow: true });
  for (let i = 0; i < 3; i++) assert.equal(s.turnEnded('f', { text: `t${i}` }).turns.length, i + 1);
  assert.equal(s.get('f').follow, true);
  assert.equal(s.has('f'), true);

  // Watched again (send_to_chat, a job, watch_chat without follow): still followed.
  s.watch('f', '', 'viber-api-linux');
  s.watch('f', 'New title', 'viber-api-linux', { follow: false });
  assert.equal(s.get('f').follow, true);
  assert.equal(s.get('f').title, 'New title');

  // Pending prompts already told are cleared at the turn's end.
  s.get('f').told.add('p1');
  s.turnEnded('f');
  assert.equal(s.get('f').told.size, 0);

  // What is held until Cru was told is in the file too (when and how: test-voice-chat-reports).
  assert.equal(JSON.parse(readFileSync(file, 'utf-8')).f.held.turns.length, 4);
  assert.equal(createWatchStore({ file }).held('f').turns[0].text, 't0');
  s.drop('f'); s.drop('a');

  // A server restart keeps the follow (park and resume keep the chat id, so it carries over too).
  const saved = JSON.parse(readFileSync(file, 'utf-8'));
  assert.deepEqual(saved.f, { title: 'New title', project: 'viber-api-linux', follow: true });
  const s2 = createWatchStore({ file });
  assert.equal(s2.get('f').follow, true);
  assert.equal(s2.turnEnded('f').project, 'viber-api-linux');
  assert.equal(s2.has('f'), true);

  // Only unwatch ends a follow, and that is kept too.
  assert.equal(s2.unwatch('f'), true);
  assert.equal(s2.unwatch('f'), false);
  assert.equal(createWatchStore({ file }).has('f'), false);

  // A broken file starts empty, not a crash.
  const s3 = createWatchStore({ file: join(dir, 'missing', 'x.json') });
  assert.equal(s3.size, 0);

  // watch_chat answers the follow as it is, not as asked.
  const tools = makeActionTools({
    chats: () => [{ id: 'f', title: 'Viber-api Docker', project: 'viber-api-linux' }],
    watch: (id, t, p, o) => s2.watch(id, t, p, o),
    unwatch: (id) => s2.unwatch(id),
  }, { pending: createPending(), locked: () => false, unrecognised: () => false, unattended: () => false, verified: () => true, away: () => null });
  const watchChat = tools.find(t => t.name === 'watch_chat');
  const r1 = await watchChat.run({ chat: 'f', follow: true });
  assert.equal(r1.follow, true, JSON.stringify(r1));
  const r2 = await watchChat.run({ chat: 'f' });
  assert.equal(r2.follow, true, JSON.stringify(r2));
  console.log('voice watches: ok');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
