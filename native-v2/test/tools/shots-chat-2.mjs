// What the chats of delivery 2's pictures say (shots-states-2.mjs puts them in
// their scenes): invented text about an invented night market, in the shapes
// the server sends (src/claude-ui.js snapshot, src/chat-waiting.js). Nothing
// here is from a real chat, and nothing asks Claude anything.
export const SEC = 1000, MIN = 60 * SEC, HOUR = 60 * MIN, DAY = 24 * HOUR;
/** A local time of a day before `now`: at(now, 1, 16, 20) is yesterday, 16:20. */
export const at = (now, daysAgo, h, m) => { const d = new Date(now); d.setDate(d.getDate() - daysAgo); d.setHours(h, m, 0, 0); return d.getTime(); };

/** The rows of a log, in order; each `ago` ms before `now` (never yesterday, or a picture taken at 00:05 has a day more), its id its place. */
export function log(now, rows) {
  const today = at(now, 0, 0, 0);
  let n = 0, t = 0;
  return rows.flat().map((r) => { const { ago, ...e } = r; if (ago !== undefined) t = Math.max(today, now - ago); return { id: `shot-${++n}`, at: e.at || t || now, ...e }; });
}
export const me = (text, more) => ({ kind: 'user', text, ...more });
export const says = (text, more) => ({ kind: 'assistant-text', text, ...more });
export const thinks = (text, more) => ({ kind: 'thinking', text, streaming: false, ...more });
let uses = 0;
export const step = (name, input, result, more) => ({ kind: 'tool', toolUseId: `toolu_shot${++uses}`, name, input, status: result === null ? 'running' : 'done', ...(result === null ? {} : { result: result || '' }), ...more });
/** Steps that ran together, under one line. */
export const group = (id, groupSummary, ...steps) => steps.map((s, i) => ({ ...s, ...(i === 0 ? { id } : {}), group: id, groupSummary }));
export const ended = (secs, costUsd) => ({ kind: 'result', subtype: 'success', isError: false, durationMs: secs * SEC, costUsd });

// ─── The conversation most states sit on ───
const OLD = "export function openStalls(stalls, hour) {\n  const open = [];\n  for (const s of stalls) {\n    if (s.from <= hour && s.to > hour) open.push(s);\n  }\n  return open;\n}\n";
const NEW = "/** The stalls open at `hour`, the busiest lane first. */\nexport function openStalls(stalls, hour) {\n  return stalls\n    .filter((s) => isOpen(s, hour))\n    .sort((a, b) => a.lane - b.lane);\n}\n\n// A stall that closes after midnight has `to` below `from`.\nconst isOpen = (s, h) => (s.to > s.from ? s.from <= h && s.to > h : h >= s.from || h < s.to);\n";
const TEST = "import test from 'node:test';\nimport assert from 'node:assert';\nimport { openStalls } from '../src/stalls.js';\n\nconst stalls = [\n  { name: 'Grilled corn', lane: 2, from: 18, to: 23 },\n  { name: 'Late noodles', lane: 1, from: 20, to: 2 },\n];\n\ntest('a stall open past midnight', () => {\n  assert.deepEqual(openStalls(stalls, 1).map((s) => s.name), ['Late noodles']);\n});\n";
const LONG = Array.from({ length: 1204 }, (_, i) => (i % 12 === 0 ? `  // Lane ${i / 12 + 1}` : `  { stall: ${i}, lane: ${Math.floor(i / 12) + 1}, name: 'Stall ${i}', from: ${17 + (i % 4)}, to: ${(22 + (i % 5)) % 24} },`)).join('\n');
export const edit = (more) => step('Edit', { file_path: 'src/stalls.js', old_string: OLD, new_string: NEW }, 'The file src/stalls.js has been updated.', more);
export const write = (more) => step('Write', { file_path: 'test/stalls.test.js', content: TEST }, 'File created at test/stalls.test.js', more);
export const long = (more) => step('Write', { file_path: 'src/all-stalls.js', content: LONG }, 'File created at src/all-stalls.js', more);
const read = (more) => step('Read', { file_path: 'src/stalls.js' }, OLD, more);
const grep = (more) => step('Grep', { pattern: 'openStalls', output_mode: 'files_with_matches' }, 'Found 3 files\nsrc/stalls.js\nsrc/page.js\nREADME.md', more);
const ls = (more) => step('Bash', { command: 'ls -la src', description: 'List the source folder' }, 'total 12\n-rw-r--r-- 1 me me  412 page.js\n-rw-r--r-- 1 me me  288 stalls.js', more);
const npm = (more) => step('Bash', { command: 'npm test', description: 'Run the tests' }, '✔ a stall open past midnight (1.2 ms)\n✔ no stalls at noon (0.3 ms)\n\ntests 2\npass 2\nfail 0', more);
const TODO = (a, b, c) => step('TodoWrite', { todos: [{ content: 'Find where the opening hours are worked out', activeForm: 'Finding where the opening hours are worked out', status: a }, { content: 'Count past midnight', activeForm: 'Counting past midnight', status: b }, { content: 'Show the open stalls first on the page', activeForm: 'Showing the open stalls first', status: c }] }, 'Todos have been modified');
const TABLE = 'The late stalls now show. What changes on the page:\n\n| Stall | Opens | Closes | At 01:00 |\n| --- | --- | --- | --- |\n| Grilled corn | 18:00 | 23:00 | closed |\n| Late noodles | 20:00 | 02:00 | **open** |\n| Tea and dates | 17:00 | 00:00 | closed |';
const CODE = 'It is one line in `src/stalls.js`; the page only asks for the hour:\n\n```js\nconst open = openStalls(stalls, new Date().getHours());\n```\n\nNext I would put the *lane map* beside the list. See [the notes](https://example.com/night-market).';
export const PROMPT = 'The page says every stall is closed after midnight. The noodle stall is open until two. Can you fix it?';

export const short = (now) => log(now, [
  me(PROMPT, { ago: 9 * MIN }), thinks('', { tokens: 1240, ago: 8.9 * MIN }),
  group('shot-g1', 'Read the opening hours and where they are used', read({ ago: 8.8 * MIN }), grep()),
  edit({ ago: 8 * MIN }), npm({ ago: 7.6 * MIN }), says(TABLE, { ago: 7.5 * MIN }), ended(84.2, 0.1186),
]);
/** Every row of 8.2 in one log. */
export const rows = (now) => log(now, [
  me('Which stalls are open now?', { by: 'owner', ago: 26 * MIN }), says('Three of the eleven: grilled corn, tea and dates, and the noodle stall.'), ended(3.4, 0.0121),
  me('The dev server printed: listening on 127.0.0.1:4310', { by: 'system', ago: 24 * MIN }),
  me(PROMPT, { ago: 22 * MIN }),
  thinks('A stall that closes at two has a closing hour below its opening hour, so the plain comparison drops it. I need to count past midnight.', { ago: 21.8 * MIN }),
  TODO('completed', 'completed', 'in_progress'),
  group('shot-g1', 'Read the opening hours and where they are used', read({ ago: 21 * MIN }), grep(), ls()),
  edit({ ago: 20 * MIN }), write(),
  step('Bash', { command: 'npm run lint', description: 'Check the style' }, 'Exit code 1\nsrc/page.js:14:7 error  \'lanes\' is assigned a value but never used', { isError: true, ago: 19 * MIN }),
  npm({ ago: 18.5 * MIN }),
  { kind: 'permission', toolName: 'Bash', displayName: 'Bash', status: 'allowed', always: true, input: { command: 'npm test' }, ago: 18.4 * MIN },
  { kind: 'goal-verdict', n: 1, text: 'The tests pass, but the page still lists the closed stalls first.', ago: 17 * MIN },
  { kind: 'notice', text: 'Auto-compact window: 400,000 tokens', ago: 16 * MIN },
  says(TABLE, { ago: 15 * MIN }), says(CODE), ended(212.8, 0.4417),
]);
export const edits = (now) => log(now, [me('Split the lanes, and write a test for the late ones.', { ago: 6 * MIN }), edit({ id: 'shot-edit', ago: 5 * MIN }), write({ id: 'shot-write' }), says('Both are in. The test covers a stall that closes after midnight.'), ended(41.7, 0.0832)]);
export const longWrite = (now) => log(now, [me('Now the whole market, every lane.', { ago: 4 * MIN }), long({ id: 'shot-long', ago: 3 * MIN }), says('Every lane is in `src/all-stalls.js`.'), ended(63.1, 0.2204)]);
const failed = (more) => step('Bash', { command: 'node scripts/print-map.mjs --lane 9', description: 'Print the lane map' }, 'Exit code 1\nError: lane 9 has no stalls\n    at printMap (scripts/print-map.mjs:12:9)', { isError: true, ...more });
export const groups = (now) => log(now, [
  me('Print the map of every lane.', { ago: 5 * MIN }),
  group('shot-g1', 'Read the lanes and the map script', read({ ago: 4.8 * MIN }), grep(), ls()),
  says('Lane 9 is empty, so I will print the others.'),
  group('shot-g2', 'Printed the lanes one by one', failed({ ago: 3 * MIN }), ls(), failed(), npm()),
  failed({ id: 'shot-failed', ago: 2 * MIN }),
  step('Bash', { command: 'node scripts/print-map.mjs --all', description: 'Print every lane' }, null, { ago: 38 * SEC }),
]);
export const failedTurn = (now) => log(now, [me('Draw the map again, larger.', { ago: 3 * MIN }), step('Read', { file_path: 'scripts/print-map.mjs' }, 'import { lanes } from \'../src/stalls.js\';\n'), says('I will make the lanes twice as wide'),
  { kind: 'result', subtype: 'error_during_execution', isError: true, durationMs: 9100, text: 'This turn failed: the connection to Claude was lost after 3 tries. Send the message again to go on.' }]);
export const twoDays = (now) => log(now, [
  me('What is left before the market opens?', { at: at(now, 1, 16, 20) }), says('Two things: the late stalls, and the lane map.', { at: at(now, 1, 16, 21) }), { ...ended(6.2, 0.0214), at: at(now, 1, 16, 21) },
  me(PROMPT, { at: now - 9 * MIN }), edit({ at: now - 8 * MIN }), npm({ at: now - 7 * MIN }), says(TABLE, { at: now - 7 * MIN }), { ...ended(84.2, 0.1186), at: now - 7 * MIN },
]);

// ─── Cards ───
const RUN = { command: 'rm -rf dist && npm run build -- --lanes all', description: 'Build the page afresh' };
export const permission = (more) => ({ kind: 'permission', toolName: 'Bash', displayName: 'Bash', status: 'pending', title: 'Claude wants to run a command', description: RUN.description, input: RUN, suggestions: [{ type: 'addRules' }], ...more });
export const pcJob = (more) => ({ kind: 'worker-job', job: 'job-shot', worker: 'Studio PC', command: 'npm run build -- --lanes all', branch: 'main', commit: '3fa81c27b0', running: true, phase: 'running', state: 'running', durationMs: 74 * SEC, copy: { sent: 42, files: 42 }, tail: '> night-market@1.0.0 build\n> node build.mjs --lanes all\n\nlane 1   14 stalls\nlane 2   12 stalls\nlane 3   17 stalls', ...more });
export const factoryResult = (more) => ({
  kind: 'factory-result', factory: 'Page team', runId: 'run_shots0000000001', parentBranch: 'main', branch: 'factory/lane-map', state: 'ask', auto: false, commit: '',
  summary: 'The **lane map** stands beside the list, and both follow the hour.\n\n- `src/map.js` draws the lanes\n- the list and the map share `openStalls`',
  diff: { added: 214, removed: 38, count: 4, files: [{ file: 'src/map.js', added: 142, removed: 0 }, { file: 'src/page.js', added: 31, removed: 27 }, { file: 'src/stalls.js', added: 9, removed: 11 }, { file: 'test/map.test.js', added: 32, removed: 0 }] },
  usage: { turns: 61, costUsd: 4.18, activeMs: 38 * MIN, handoffs: 7, chats: 5 }, followUps: [{ id: 'F3', blocking: false, text: 'The map has no name for a screen reader.', where: 'src/map.js:41' }], ...more,
});
const Q1 = { header: 'Map', question: 'Where should the lane map go?', multiSelect: false, options: [{ label: 'Beside the list', description: 'Both in sight; the list gets narrower' }, { label: 'Above the list', description: 'The map first, full width' }, { label: 'On its own page', description: 'A link from the list' }] };
const Q2 = { header: 'Lanes', question: 'Which lanes should it show?', multiSelect: true, options: [{ label: 'Food', description: 'Lanes 1 to 4' }, { label: 'Crafts', description: 'Lanes 5 to 7' }, { label: 'Music', description: 'The square' }] };
const Q3 = { header: 'Colour', question: 'How are the open stalls marked?', multiSelect: false, options: [{ label: 'A lantern', description: '' }, { label: 'A brighter name', description: '' }] };
export const question = (several, more) => ({ kind: 'question', toolName: 'AskUserQuestion', status: 'pending', input: { questions: several ? [Q1, Q2, Q3] : [Q1] }, ...more });
export const QUESTIONS = [Q1, Q2, Q3];
const NETS = [{ id: 'home', name: 'Home Wi-Fi' }, { id: 'phone', name: 'Phone' }, { id: 'server', name: 'This server' }];
export const homepool = (kind, more) => ({ kind: 'homepool', requestId: `hp-${kind}`, req: { kind, name: '', networks: ['home'], reason: kind === 'browser' ? 'The council page shows its opening hours only to a browser on the island.' : 'The tide table answers only to addresses on the island.', project: 'lantern' }, networks: NETS, status: 'pending', ...more });
export const PLAN = '## The lane map\n\n1. Move the hours into `src/hours.js`, so the list and the map ask the same thing\n2. Draw the lanes as one SVG, a row per lane\n3. Light the stalls that are open\n4. Test both past midnight\n\n**Not in it:** the music square, which has no lanes.\n\n```js\nexport const lanes = groupBy(stalls, (s) => s.lane);\n```';
const agent = (id, description, subagentType, status, started, over, more) => ({ toolUseId: id, kind: 'agent', description, subagentType, status, startedAt: started, ...(over ? { endedAt: over } : {}), messages: [], count: 0, ...more });
export const agents = (now) => [
  agent('toolu_agent1', 'Check the hours of every stall', 'Explore', 'running', now - 96 * SEC, 0, { progress: 'Reading src/stalls.js', usage: { total_tokens: 18400 }, messages: log(now, [
    me('Check that every stall has an opening and a closing hour, and list the ones that close after midnight.', { ago: 95 * SEC }), step('Glob', { pattern: 'src/**/*.js' }, 'src/page.js\nsrc/stalls.js\nsrc/map.js', { ago: 90 * SEC }), read({ ago: 80 * SEC }),
    says('Eleven stalls, all with both hours. Two close after midnight: **Late noodles** and **Tea and dates**.', { ago: 20 * SEC }), step('Grep', { pattern: 'to:', path: 'src/stalls.js' }, null, { ago: 12 * SEC })]) }),
  agent('toolu_agent2', 'Draw the lanes as SVG', 'general-purpose', 'completed', now - 9 * MIN, now - 5 * MIN, { usage: { total_tokens: 42100 } }),
  agent('toolu_agent3', 'Find a font with Dhivehi letters', 'general-purpose', 'failed', now - 12 * MIN, now - 10 * MIN, { usage: { total_tokens: 6300 } }),
  { ...agent('toolu_task1', 'Dev server on 4310', '', 'running', now - 14 * MIN), kind: 'task' },
  { ...agent('toolu_task2', 'Watch the tests', '', 'completed', now - 20 * MIN, now - 11 * MIN), kind: 'task' },
];
export const agentLog = (now) => [...short(now), ...log(now, [me('Check the hours, and draw the map while you do.', { ago: 98 * SEC }),
  step('Agent', { description: 'Check the hours of every stall', subagent_type: 'Explore' }, null, { toolUseId: 'toolu_agent1', ago: 96 * SEC }), step('Agent', { description: 'Find a font with Dhivehi letters', subagent_type: 'general-purpose' }, 'failed', { toolUseId: 'toolu_agent3', isError: true })]).map((e) => ({ ...e, id: 'a-' + e.id }))];
/** Two more rows after a log. */
export const more = (now, before, ...more) => [...before, ...log(now, more).map((e) => ({ ...e, id: /^shot-\d/.test(e.id) ? 'z-' + e.id : e.id }))];
