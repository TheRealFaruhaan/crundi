#!/usr/bin/env node
/**
 * Seeds for the owner's try of phase 7a, Kanban and Factory (docs/build/redesign-7a.md 2.5).
 *
 *   node scripts/seed-factory-try.mjs <dataDir> <project> <projectFolder>
 *
 * Writes only into the try's own data folder (and the try's scratch project folder):
 * - factories: a copy of "Crundi redesign (Director)" read from the live server's data (read only; skipped and
 *   said when this machine has none), and the Finish onward example (scripts/fixtures/factory-finish-onward.json);
 * - a Kanban board for <project> with 12 cards over the four columns, with subtasks, an attachment (a small SVG
 *   linked to a card), and one card whose kanban trigger started a run of the Finish onward example: that run is
 *   written as a journal that walked to Web tester (Web shell's Finish leading on) and was then stopped, so the
 *   card shows its run line and the run view its tree without spending anything on Claude;
 * - <projectFolder> is registered as <project> and made a git repository with one commit when it is not one, so
 *   the owner can start a real run from a card.
 *
 * Idempotent: a second run changes nothing. Run it before the try's Crundi starts (owner-try.sh up does): a
 * running server reads its runs once, at boot. A data folder inside ~/.config/crundi or ~/.local/share/crundi
 * is refused, and so is a project whose folder is outside the try's own folder (the data folder's parent, or
 * TRY_DIR; scripts/try-guard.mjs): an alias that names a real project under the projects folder is refused.
 */
import { readFileSync, existsSync, mkdirSync, writeFileSync, readdirSync } from 'node:fs';
import { join, resolve, dirname, sep } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { tryRootOf, outsideTry } from './try-guard.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8').replace(/\r\n/g, '\n'));
const LIVE_DATA = process.env.CRUNDI_LIVE_DATA || join(homedir(), '.config', 'crundi', 'data');
const COPY_NAME = 'Crundi redesign (Director)';
const RUN_ID = 'run_seed7a01';
const CARD_RUN = 'Web shell, tested before it ships';

function liveDataDirs() {
  const h = homedir();
  return [join(h, '.config', 'crundi'), join(h, '.local', 'share', 'crundi')].map((p) => resolve(p));
}
function writeIfChanged(file, body) {
  try { if (readFileSync(file, 'utf8') === body) return false; } catch { /* new */ }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, body);
  return true;
}

/** The twelve cards: [column, title, description, subtasks [text, done]]. */
export const CARDS = [
  ['backlog', 'Write the release notes', 'For 1.22: Kanban and Factory.', [['Collect the changes', false], ['Screenshots of the run view', false]]],
  ['backlog', 'Kanban list view on the phone', 'One column of rows, grouped by column.', []],
  ['backlog', 'Docs sweep', '', [['Factory guide', true], ['Skill', false], ['Spec', false]]],
  ['todo', 'Dry run from Android', 'The engine on the server, one step at a time.', [['Route', true], ['Screen', false]]],
  ['todo', 'Auto-compact per person', 'A size per employee, Auto by default.', []],
  ['todo', 'Webhook trigger for Grafana', 'Signed calls, idempotent on the group key.', [['Signature', false], ['Idempotency key', false], ['CR template', false]]],
  ['in_progress', CARD_RUN, 'The Finish onward example: Web lead, then Web tester, then Approved?.', [['Shell', true], ['Panels', true], ['Test', false]]],
  ['in_progress', 'Permission cards for the person', 'Allow once, allow for this run, deny.', [['Server', true], ['Web', false], ['Android', false]]],
  ['in_progress', 'Department frames on the canvas', '', []],
  ['done', 'Factory branches', 'Departments with their own branches.', [['Engine', true], ['Validator', true], ['Recovery', true]]],
  ['done', 'Run view fixtures', 'Shapes for the clients.', []],
  ['done', 'Card run line', 'A card that started a run shows it.', [['Server', true]]],
];

export async function seed({ dataDir, project, folder, log = () => {} }) {
  const data = resolve(String(dataDir || ''));
  if (!dataDir) return { ok: false, error: 'Give the try\'s data folder' };
  for (const live of liveDataDirs()) if (data === live || data.startsWith(live + sep)) return { ok: false, error: `${data} is the live server's data: seeds go only into a try's own data folder` };
  if (!/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(String(project || ''))) return { ok: false, error: 'Give the project\'s alias' };
  if (!folder) return { ok: false, error: 'Give the project\'s folder' };
  process.env.DATA_DIR = data;
  if (!process.env.DOTENV_PATH) process.env.DOTENV_PATH = join(data, '.env');
  process.env.CRUNDI_DEV ||= '1'; // a missing .env never falls back to the installed server's (src/paths.js)
  mkdirSync(data, { recursive: true });
  const { config } = await import('../src/config.js');
  if (resolve(config.dataDir) !== data) return { ok: false, error: `This process already uses the data folder ${config.dataDir}: run the seeds in a process of their own` };
  const out = { ok: true, factories: [], cards: 0, run: '', skipped: [], changed: 0 };

  // The project, as a git repository (a real run needs one), inside the try's own folder only
  // (decision 17): neither the folder given nor one an alias already names may be outside it.
  const { getProject, registerProject } = await import('../src/project-store.js');
  const root = tryRootOf(data);
  const known = getProject(project);
  const given = outsideTry(root, project, folder);
  if (given) return { ok: false, error: given };
  if (known) { const why = outsideTry(root, project, known.path, { found: true }); if (why) return { ok: false, error: why }; }
  const dir = known ? resolve(known.path) : resolve(folder);
  mkdirSync(dir, { recursive: true });
  if (!existsSync(join(dir, '.git'))) {
    const g = (a) => execFileSync('git', a, { cwd: dir, stdio: 'pipe' });
    if (!existsSync(join(dir, 'README.md'))) writeFileSync(join(dir, 'README.md'), 'Scratch project for trying phase 7a.\n');
    g(['init', '-q', '-b', 'dev']);
    g(['-c', 'user.name=Crundi try', '-c', 'user.email=try@crundi.local', 'add', '.']);
    g(['-c', 'user.name=Crundi try', '-c', 'user.email=try@crundi.local', 'commit', '-q', '-m', 'Start']);
    log(`made ${dir} a git repository`); out.changed++;
  }
  if (!known) {
    const r = registerProject(project, dir, project);
    if (r && r.ok === false) return { ok: false, error: r.error || 'Could not add the project' };
    log(`added the project ${project} (${dir})`); out.changed++;
  }

  // Factories: fixed ids, so a second seed overwrites nothing it did not write.
  const { normalizeFactory, layoutFactory } = await import('../src/factory-model.js');
  const fdir = join(data, 'factories');
  const putFactory = (id, def) => {
    const file = join(fdir, id + '.json');
    let have = null;
    try { have = readJson(file); } catch { have = null; }
    if (have) return false;   // seeded before (and maybe edited since in the try): left alone
    const n = layoutFactory(normalizeFactory(def));
    const now = new Date().toISOString();
    writeIfChanged(file, JSON.stringify({ id, name: n.name, description: n.description || '', version: 1, createdAt: now, updatedAt: now, settings: n.settings, roster: n.roster, nodes: n.nodes, edges: n.edges }, null, 2) + '\n');
    return true;
  };
  let copied = null;
  try {
    for (const f of readdirSync(join(LIVE_DATA, 'factories'))) {
      if (!f.endsWith('.json')) continue;
      const j = readJson(join(LIVE_DATA, 'factories', f));
      if (j && j.name === COPY_NAME) { copied = j; break; }
    }
  } catch { copied = null; }
  if (copied) {
    const { id: _id, version: _v, createdAt: _c, updatedAt: _u, ...def } = copied;
    if (putFactory('f_try_redesign', def)) { log(`copied "${COPY_NAME}"`); out.changed++; }
    out.factories.push('f_try_redesign');
  } else out.skipped.push(`"${COPY_NAME}" is not on this machine's live server`);
  const fo = readJson(join(here, 'fixtures', 'factory-finish-onward.json'));
  if (putFactory('f_try_finishonward', fo)) { log('added the Finish onward example'); out.changed++; }
  out.factories.push('f_try_finishonward');

  // The board.
  const kanban = await import('../src/kanban-store.js');
  const board = kanban.getBoard(project);
  let runCard = board.tasks.find(t => t.title === CARD_RUN);
  if (!board.tasks.some(t => t.title === CARDS[0][1])) {
    for (const [status, title, description, todos] of CARDS) {
      const r = kanban.addTask(project, { title, description, status, todos: todos.map(t => t[0]) });
      if (!r.ok) return { ok: false, error: r.error };
      todos.forEach(([text, done], i) => { if (done) kanban.updateTodo(project, r.task.id, r.task.todos[i].id, { done: true }); });
      if (title === CARD_RUN) runCard = r.task;
      out.cards++;
    }
    log(`added ${out.cards} cards`); out.changed++;
  }
  // The attachment: a small picture on the card of the run.
  const media = await import('../src/media-store.js');
  if (runCard && !media.listMedia({ project, linkFilter: { type: 'task', taskId: runCard.id } }).length) {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="160" viewBox="0 0 320 160"><rect width="320" height="160" rx="12" fill="#16171b"/><rect x="24" y="24" width="120" height="40" rx="8" fill="none" stroke="#6366f1" stroke-dasharray="4 3"/><text x="36" y="49" fill="#e8e8ea" font-family="sans-serif" font-size="13">Web lead</text><path d="M144 44h40" stroke="#5b5e66"/><rect x="184" y="24" width="112" height="40" rx="8" fill="none" stroke="#5b5e66"/><text x="196" y="49" fill="#e8e8ea" font-family="sans-serif" font-size="13">Web tester</text><text x="24" y="120" fill="#9a9ca3" font-family="sans-serif" font-size="12">Finish onward: the department, then its tester</text></svg>';
    const r = media.addMediaFromBuffer({ name: 'finish-onward.svg', buffer: Buffer.from(svg), project, link: { type: 'task', taskId: runCard.id } });
    if (r.ok) { log('attached finish-onward.svg'); out.changed++; }
  }

  // The card's run: a journal that walked the Finish onward example to Web tester, then stopped.
  const runDir = join(data, 'factory-runs', RUN_ID);
  if (runCard && !existsSync(join(runDir, 'events.jsonl'))) {
    const { reduce, JOURNAL_VERSION } = await import('../src/factory-journal.js');
    const E = await import('../src/factory-engine.js');
    // The run's snapshot is the factory as stored, so its canvas draws the editor's own
    // positions (UAT WC-14), as a run started from the saved factory would.
    const stored = readJson(join(fdir, 'f_try_finishonward.json'));
    const factory = normalizeFactory({ name: stored.name, description: stored.description, settings: stored.settings, roster: stored.roster, nodes: stored.nodes, edges: stored.edges });
    const t0 = Date.now() - 50 * 60_000;
    let n = 0, rec = null;
    const events = [];
    const add = (ev) => { const e = { ...ev, at: new Date(t0 + (n++) * 3 * 60_000).toISOString() }; events.push(e); rec = reduce(rec, e); };
    add({ type: 'start', v: JOURNAL_VERSION, id: RUN_ID, project, factory, task: CARD_RUN, cr: null,
      trigger: { id: 'trg_seed7a', name: 'Card to To do', source: `card "${CARD_RUN}"`, cardId: runCard.id },
      factoryId: 'f_try_finishonward', factoryVersion: 1,
      wt: { repo: dir, root: join(data, 'seed-worktrees', RUN_ID), path: join(data, 'seed-worktrees', RUN_ID, 'main'), branch: 'factory/seed-finish-onward', parentBranch: 'dev', baseCommit: '', dirty: false } });
    add({ type: 'begin' });
    const hand = (who, payload) => { const t = E.tokensFor(rec.state, who)[0]; if (!t) throw new Error('seed run: nobody waiting for ' + who); add({ type: 'handoff', tokenId: t.id, by: who, payload: { summary: payload.summary, ...payload }, treeHash: 'seed' + n }); };
    hand('manager', { summary: 'Web and Design go out together.', send: [{ branch: 'web', message: 'Build the web shell' }, { branch: 'design', message: 'The tokens' }] });
    hand('designer', { summary: 'The tokens are in.' });
    hand('manager', { summary: 'Design read; waiting for Web.' });
    hand('weblead', { summary: 'Shell and Panels at once.', send: ['shell', 'panels'] });
    hand('shelldev', { summary: 'The shell is built.' });
    hand('webreviewer', { summary: 'The shell is reviewed.' });
    hand('weblead', { summary: 'Shell read; Panels still out.' });
    hand('paneldev', { summary: 'The panels are built.' });
    hand('weblead', { summary: 'Web shell is done for round 1.', finish: true });
    add({ type: 'stop', reason: 'Seeded for the try: stopped while Web tester had the work' });
    mkdirSync(runDir, { recursive: true });
    writeFileSync(join(runDir, 'events.jsonl'), events.map(e => JSON.stringify(e)).join('\n') + '\n');
    log(`wrote the run ${RUN_ID} (${rec.state.status})`); out.changed++;
  }
  out.run = RUN_ID;
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dataDir, project, folder] = process.argv.slice(2);
  const r = await seed({ dataDir, project, folder, log: (m) => console.log('seed: ' + m) });
  if (!r.ok) { console.error('seed-factory-try: ' + r.error); process.exit(1); }
  for (const s of r.skipped) console.log('seed: skipped: ' + s);
  console.log(`seed: ${r.changed ? 'done' : 'nothing to change'} (${r.factories.length} factories, run ${r.run})`);
}
