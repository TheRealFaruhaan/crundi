// What the pictures' server holds before it starts (tools/test-server.sh runs
// it through CRUNDI_TEST_SEED): the same data for the web page's picture and
// the native client's. Only into the test server's own folder, with the seeds
// of the owner's tries (scripts/seed-*.mjs) where they have the state.
//
//   node test/tools/shots-seed.mjs <the test server's folder>
//
// Projects: Harbour (all of it) and Atlas (a chat of its own).
//
// A LATER DELIVERY'S DATA is a file beside this one, shots-seed-<n>.mjs, found
// by its name and run after this one. It exports either or both of
//
//   before(on)   before the server starts, so files can be written. on: { D, data,
//                harbour, atlas (their folders), now, put(dir, file, text),
//                git(dir, args, when), seed('seed-git-try.mjs', ...args): a script
//                of scripts/, registerProject(alias, dir, name) }
//   after(on)    once it runs and delivery 1's chats are there. on: { call(method,
//                path, body), chat(project, title, ...asks): its id, session }. What
//                it returns goes into the session: { pumps: id } is $pumps in a row
//
// Every picture shares this one server: a chat or terminal more in Harbour is a
// panel more in every workbench picture, a card more shows in the jump list. Put
// what is only yours in a project of its own (a row's option `project`).
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const D = process.argv[2];
if (!D || !process.env.DATA_DIR) { console.error('Run by tools/test-server.sh: shots-seed.mjs <folder>, with DATA_DIR set'); process.exit(2); }
const root = fileURLToPath(new URL('../../../', import.meta.url));
const data = process.env.DATA_DIR, harbour = join(D, 'harbour'), atlas = join(D, 'atlas');
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR, now = Date.now();

// ─── Two projects, each a repository; Harbour with work not committed yet ───
const put = (dir, file, text) => { mkdirSync(join(dir, file, '..'), { recursive: true }); writeFileSync(join(dir, file), text); };
const git = (dir, args, when = now) => execFileSync('git', ['-c', 'user.name=Aisha', '-c', 'user.email=aisha@example.com', ...args], { cwd: dir, stdio: 'pipe', env: { ...process.env, GIT_AUTHOR_DATE: new Date(when).toISOString(), GIT_COMMITTER_DATE: new Date(when).toISOString() } });
const SERVER = (port, more = '') => `import { createServer } from 'node:http';\nimport { boats } from './boats.js';\n\nconst port = ${port};\n\ncreateServer((req, res) => {\n  res.setHeader('content-type', 'application/json');\n${more}  res.end(JSON.stringify(boats()));\n}).listen(port);\n`;
for (const [dir, name] of [[harbour, 'Harbour'], [atlas, 'Atlas']]) {
  mkdirSync(dir, { recursive: true });
  put(dir, 'README.md', `# ${name}\n\nBerths, tides and who is in.\n`);
  put(dir, 'package.json', JSON.stringify({ name: name.toLowerCase(), private: true, type: 'module', scripts: { start: 'node src/server.js' } }, null, 2) + '\n');
  // Atlas has a picture of its own to be found, Harbour its letters (the rail, Icon…).
  if (dir === atlas) put(dir, 'public/icon.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#1f6f78"/><path d="M12 44 28 18l9 14 6-9 9 21z" fill="#e8f1f2"/></svg>\n');
  git(dir, ['init', '-q', '-b', 'main']);
  git(dir, ['add', '.']); git(dir, ['commit', '-q', '-m', `Start ${name}`], now - 6 * DAY);
}
put(harbour, 'src/server.js', SERVER(4300));
put(harbour, 'src/boats.js', "export const boats = () => [\n  { name: 'Dhoni', berth: 4 },\n  { name: 'Ferry', berth: 1 },\n];\n");
git(harbour, ['add', '.']); git(harbour, ['commit', '-q', '-m', 'Serve the boats and their berths'], now - 3 * DAY);
put(harbour, 'src/tides.js', "export const tides = (day) => ({ day, high: '06:12', low: '12:31' });\n");
git(harbour, ['add', '.']); git(harbour, ['commit', '-q', '-m', 'Tides for a day'], now - 20 * HOUR);
put(harbour, 'src/server.js', SERVER(4310, "  if (req.url === '/tides') { res.end(JSON.stringify(tides(new Date()))); return; }\n").replace("from './boats.js';\n", "from './boats.js';\nimport { tides } from './tides.js';\n"));
git(harbour, ['add', '.']);
put(harbour, 'README.md', '# Harbour\n\nBerths, tides and who is in.\n\nStart it with `npm start`.\n');
put(harbour, 'docs/plan.md', '# Plan\n\n- [ ] A page for the tides\n- [ ] Berths on a map\n');
// (The seeds below write widgets into the project: not work to show in Git.)
put(harbour, '.git/info/exclude', '.crundi/\n.claude/\nnotes.jsonl\n*.wav\n');

const { registerProject } = await import(new URL('../../../src/project-store.js', import.meta.url));
for (const [alias, dir, name] of [['harbour', harbour, 'Harbour'], ['atlas', atlas, 'Atlas']]) { const r = registerProject(alias, dir, name); if (r && r.ok === false) throw new Error(r.error); }

// ─── The board, the factories and a run; notes, mind map, media, schedule, services, inbox, secrets, a PC; widgets ───
// The live server's own factory is not copied (CRUNDI_LIVE_DATA): every machine gets the same data.
const env = { ...process.env, TRY_DIR: D, CRUNDI_LIVE_DATA: join(D, 'nothing-live') };
const seed = (script, ...args) => execFileSync(process.execPath, [join(root, 'scripts', script), ...args], { env, stdio: ['ignore', 'pipe', 'inherit'] });
seed('seed-factory-try.mjs', data, 'harbour', harbour);
seed('seed-tabs-try.mjs', data, 'harbour', D);
seed('seed-widgets.mjs', data, 'harbour', harbour);
// (Not the one docked in the workbench: it would take a third of every picture of it.)
// Two chips in the top bar: the seeds' CI chip, and this one.
const W = await import(new URL('../../../src/widget-store.js', import.meta.url));
for (const id of ['task-progress']) W.remove('harbour', id);
const tide = { type: 'native', title: 'Tide', slot: 'chip', chip: { source: 'tide', path: 'now', label: 'High' }, view: { type: 'text', text: 'High tide at {{tide.now}}' } };
const chip = W.upsert('harbour', 'tide', { title: 'Tide', slot: 'chip', icon: '', lifecycle: 'pinned', chat: '' });
if (chip.ok) { put(W.sourceDir('harbour', 'tide'), 'widget.json', JSON.stringify(tide, null, 2) + '\n'); W.push('harbour', 'tide', 'tide', { value: { now: '06:12' } }); }

// ─── Things waiting on you: a collaborator's merge and a service (they outlive a restart, so they can be written) ───
put(data, 'approvals.json', JSON.stringify({ requests: [
  { id: 'a11ce00000000001', kind: 'merge', collabId: 'seed', collabKey: 'seed', name: 'Aisha', project: 'harbour', title: 'Merge her branch into main', detail: 'The tides page is done, and the tests pass.', sessionId: '', requestId: '', payload: null, createdAt: now - 12 * MIN, status: 'pending' },
  { id: 'a11ce00000000002', kind: 'service', collabId: 'seed', collabKey: 'seed', name: 'Aisha', project: 'harbour', title: 'Run a service in harbour: tides', detail: 'command: npm start\ncwd: src', sessionId: '', requestId: '', payload: { alias: 'harbour', name: 'tides', command: 'npm start', cwd: harbour }, createdAt: now - 4 * MIN, status: 'pending' },
] }, null, 2));

// ─── The usage history: 30 days, a sample every half hour, drawn by rule and not by chance ───
const FIVE = 5 * HOUR, WEEK = 7 * DAY, weekEnd = now + 2 * DAY + 4 * HOUR, fiveEnd = now + HOUR + 23 * MIN, records = [];
for (let at = now - 30 * DAY; at <= now; at += 30 * MIN) {
  const weekReset = weekEnd - Math.floor((weekEnd - at) / WEEK) * WEEK, fiveReset = fiveEnd - Math.floor((fiveEnd - at) / FIVE) * FIVE;
  const gone = 1 - (weekReset - at) / WEEK, went = 1 - (fiveReset - at) / FIVE, day = Math.floor(at / DAY);
  records.push({ at, week: Math.min(100, Math.round(100 * gone * (1.05 + 0.12 * Math.sin(day)))), five: Math.min(100, Math.round(100 * went * (0.75 + 0.45 * Math.abs(Math.sin(Math.floor(fiveReset / FIVE)))))),
    weekOpt: Math.round(100 * gone), fiveOpt: Math.round(100 * went), weekReset: new Date(weekReset).toISOString(), fiveReset: new Date(fiveReset).toISOString() });
}
put(data, 'usage-history.json', JSON.stringify(records));
rmSync(join(D, 'proj'), { recursive: true, force: true });
// No "While you were away" after five quiet minutes: it would be in the later pictures only.
appendFileSync(process.env.DOTENV_PATH, `CRUNDI_RECAP_IDLE_MS=${DAY}\n`);
for (const f of readdirSync(new URL('.', import.meta.url)).sort()) if (/^shots-seed-.+\.mjs$/.test(f)) await (await import('./' + f)).before?.({ D, data, harbour, atlas, now, put, git, seed, registerProject });
if (!existsSync(join(data, 'approvals.json'))) throw new Error('the seed did not land');
console.log('seeded for the pictures');
