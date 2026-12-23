// What delivery 2's pictures need on the pictures' server (shots-seed.mjs says
// when it runs): the project Lantern with one chat ($pics, the one every scene
// of shots-states-2.mjs shows), three parked panes and the earlier sessions the
// chooser lists. Invented text only, and only into the stub server's own home
// and folder. The chat's Claude is the stub (tools/claude-stub.mjs): no account
// is used and nothing leaves the machine.
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, openSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHAT, PROJECT } from './shots-states-2.mjs';

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const PARKED = { parkedShort: '5a0e000000000001', parkedLong: '5a0e000000000002', parkedShell: '5a0e000000000003' };
// [session key, its title, ago, tokens, model, what was asked and said, …]
const SESSIONS = [
  ['short', 'Stall list', 3 * HOUR, 42300, 'claude-opus-5-5', 'List every stall with its lane.', 'Eleven stalls in three lanes:\n\n- **Lane 1**: late noodles, tea and dates\n- **Lane 2**: grilled corn, fried fish, sugar cane\n- **Lane 3**: lamps, baskets and six more', 'Sort them by when they open.', 'Sorted. The first opens at 17:00 (tea and dates), the last at 20:00 (late noodles).'],
  ['long', 'Lantern festival map', 27 * HOUR, 163900, 'claude-opus-5-5', 'Draw the whole festival: the lanes, the square and the pier.', 'The map is in `src/festival.js`. The lanes are to scale; the pier is drawn shorter than it is, so it fits a phone.', 'Mark where the lanterns are let go.', 'Marked: three places along the pier, each with its time.\n\n| Place | Time |\n| --- | --- |\n| Pier head | 20:30 |\n| Steps | 20:45 |\n| Beach | 21:00 |'],
  ['s3', 'Tide table', 2 * DAY, 18200, 'claude-sonnet-5-5', 'When is high tide on Friday?', 'At 06:12 and 18:40.'],
  ['s4', 'Ferry times on the page', 5 * DAY, 96400, 'claude-fable-5-2', 'Put the last ferry on the page.', 'It is under the list: the last ferry leaves at 23:15.'],
  ['s5', 'Colours for the lamps', 16 * DAY, 7100, 'claude-haiku-5-5', 'Three warm colours for the lamps, please.', 'Amber, apricot and brick.'],
];
const uuid = (i) => `5e55${String(i).padStart(4, '0')}-0000-4000-8000-000000000000`;

/** Before the server starts: the project, the transcripts, and the panes parked in it. */
export async function before({ D, data, now, put, git, registerProject }) {
  // The transcripts go where Claude Code keeps them, in the stub's home and nowhere else (tools/stub-server.sh sets it).
  const home = process.env.HOME || '';
  if (home !== `${D}-home`) throw new Error(`shots-seed-2.mjs writes only in ${D}-home, and HOME is ${home}`);
  const dir = join(D, PROJECT);
  put(dir, 'README.md', '# Night market\n\nEleven stalls, three lanes, open past midnight.\n');
  put(dir, 'src/stalls.js', "export const stalls = [\n  { name: 'Late noodles', lane: 1, from: 20, to: 2 },\n  { name: 'Grilled corn', lane: 2, from: 18, to: 23 },\n];\n");
  git(dir, ['init', '-q', '-b', 'main']); git(dir, ['add', '.']); git(dir, ['commit', '-q', '-m', 'Start the night market'], now - 6 * DAY);
  const r = registerProject(PROJECT, dir, 'Lantern'); if (r && r.ok === false) throw new Error(r.error);

  const where = join(home, '.claude', 'projects', dir.replace(/[^a-zA-Z0-9]/g, '-'));
  mkdirSync(where, { recursive: true });
  SESSIONS.forEach(([, title, ago, tokens, model, ...talk], i) => {
    const end = now - ago, sessionId = uuid(i + 1), rows = [{ type: 'ai-title', aiTitle: title, sessionId }];
    talk.forEach((text, n) => {
      const mine = n % 2 === 0, one = { sessionId, cwd: dir, isSidechain: false, uuid: `${sessionId}-${n}`, parentUuid: n ? `${sessionId}-${n - 1}` : null, timestamp: new Date(end - (talk.length - 1 - n) * 2 * MIN).toISOString() };
      rows.push(mine ? { type: 'user', ...one, message: { role: 'user', content: text } }
        : { type: 'assistant', ...one, message: { id: `msg_${i}_${n}`, type: 'message', role: 'assistant', model, content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: { input_tokens: 12, output_tokens: 90, cache_creation_input_tokens: 1200, cache_read_input_tokens: tokens - 1212 } } });
    });
    const file = join(where, `${sessionId}.jsonl`);
    writeFileSync(file, rows.map((x) => JSON.stringify(x)).join('\n') + '\n');
    utimesSync(file, new Date(end), new Date(end));
  });

  const pane = (id, kind, title, order, more) => ({ id, project: PROJECT, kind, title, titleBy: 'auto', longTitle: '', order, sessionId: '', opts: { model: '', effort: '', skipPermissions: false }, status: 'parked', reason: 'idle', ...more });
  const shell = 'lantern$ npm run build\n\n> night-market@1.0.0 build\n> node build.mjs --lanes all\n\nlane 1   \x1b[32m2 stalls\x1b[0m\nlane 2   \x1b[32m3 stalls\x1b[0m\nlane 3   \x1b[32m6 stalls\x1b[0m\n\nbuilt in 2.4 s\nlantern$ ';
  const file = join(data, 'panes.json');
  let had = {}; try { had = JSON.parse(readFileSync(file, 'utf8')).panes || {}; } catch { /* the first ones */ }
  writeFileSync(file, JSON.stringify({ v: 1, panes: { ...had,
    [PARKED.parkedShort]: pane(PARKED.parkedShort, 'ui', 'Stall list', 1, { sessionId: uuid(1), cwd: dir, parkedAt: now - 2 * HOUR }),
    [PARKED.parkedLong]: pane(PARKED.parkedLong, 'ui', 'Lantern festival map', 2, { sessionId: uuid(2), cwd: dir, parkedAt: now - 26 * HOUR }),
    [PARKED.parkedShell]: pane(PARKED.parkedShell, 'terminal', 'Build log', 3, { opts: { shellOnly: true }, parkedAt: now - 40 * MIN, reason: 'restart', screen: shell }) } }), { mode: 0o600 });
}

/** Once it runs: the chat the scenes show, and the front that shows them (its address is the session's from now on). */
export async function after({ chat, session }) {
  const pics = await chat(PROJECT, CHAT, 'List the numbers one to ten as words');
  const port = session.port + 2, D = `/tmp/crundi-devtest-${session.port}`;
  if (execFileSync('ss', ['-ltnH', `sport = :${port}`]).toString().trim()) throw new Error(`port ${port} (the second front's) is taken; pick another port`);
  const out = openSync(`${D}/front-2.log`, 'a');
  const f = spawn(process.execPath, [fileURLToPath(new URL('shots-front-2.mjs', import.meta.url)), String(port), String(session.port + 1), D], { detached: true, stdio: ['ignore', out, out] });
  writeFileSync(`${D}/front-2.pid`, String(f.pid));
  f.unref();
  return { pics, ...PARKED, sessionLong: uuid(2), front: `http://127.0.0.1:${port}` };
}
