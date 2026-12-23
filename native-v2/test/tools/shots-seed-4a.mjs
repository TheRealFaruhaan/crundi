// What delivery 4a's pictures need on the pictures' server (shots-seed.mjs says
// when it runs; shots-states-4a.mjs has the pictures): Kanban, Factories, the
// editor, runs, Git and Files. Invented names and text only, all under the test
// server's own folder, in projects of its own:
//
//   orchard      the board, the triggers, a run at work (with its past ones), and the files
//   kiln         a run that waits on you: a permission and a question
//   ferry        a paused run          loom   a crashed run        mill   a finished run, your decision
//   try-git      scripts/seed-git-try.mjs: branches, merges, a worktree, uncommitted work
//   try-two      two repositories in one folder
//   clash        a merge under way, with a conflict of each kind
//   attic        a folder that is no repository
//
// The runs are made by the real runner (src/factory-runner.js) with a scripted
// team and a clock that is set, so their histories have real spacing. The server
// finds them unfinished when it starts and marks them crashed; `after` recovers
// those that go on, whose people are then the stub Claude (tools/claude-stub.mjs:
// "keep at it" works on without end). No account, and nothing is sent to Claude.
//
//   node shots-seed-4a.mjs --runs <data folder> <D>     makes the runs (its own process: it sets the clock and the worktrees' folder)
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { picture } from './shots-kit.mjs';

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const iso = (t) => new Date(t).toISOString();

// ─── The factories ───
const P = (id, name, persona, model = '', extra = {}) => ({ id, name, persona, model, effort: '', memory: 'fresh', ...extra });
const lead = (id, name, department, persona, extra = {}) => P(id, name, persona, 'opus', { role: 'manager', department, memory: 'keep', effort: 'high', ...extra });
const node = (id, type, more = {}) => ({ id, type, label: '', position: { x: 0, y: 0 }, ...more });
const does = (id, label = '') => node(id, 'employee', { employeeId: id, label });
const runs = (id, ...branches) => node(id, 'manager', { ...(id === 'dir' ? {} : { employeeId: id }), branches: branches.map(([b, name]) => ({ id: b, name })) });
const yesno = (id, question, answeredBy, more = {}) => node(id, 'decision', { label: 'Approved?', decision: { kind: 'yesno', question, options: [], answeredBy, ...more } });
/** 'a>b', 'a:no>b' (from the handle "no"), with what else the line has. */
const wire = (...lines) => lines.map((l, i) => { const [path, more] = Array.isArray(l) ? l : [l, {}]; const [from, target] = path.split('>'), [source, sourceHandle = 'out'] = from.split(':'); return { id: `w${i + 1}`, source, sourceHandle, target, ...more }; });
const DIRECTOR = P('manager', 'Director', 'You run the orchard’s website: you send the work out, read what comes back, and decide.', 'opus', { memory: 'keep', effort: 'high' });

/** The size of the mockup's: departments in departments' places, a Finish that leads on, a question for the owner. */
function website() {
  return {
    name: 'Orchard website', description: 'The shop, its look and the phone, each with a lead of its own.',
    roster: [DIRECTOR,
      P('planner', 'Planner', 'You write what a change needs, one page at most.', 'opus'),
      lead('shoplead', 'Shop lead', 'Shop', 'You run the shop: its window, the basket and the prices.', { autocompact: 400_000 }),
      P('windowdev', 'Window developer', 'You build the shop window.', 'sonnet'), P('shopreader', 'Shop reviewer', 'You read the shop’s changes.', 'opus'),
      P('basketdev', 'Basket developer', 'You build the basket.', 'sonnet'), P('pricedev', 'Price developer', 'You keep the prices right.', 'sonnet'),
      P('shoptester', 'Shop tester', 'You buy a crate of pears, on a phone and on a desktop.', 'sonnet'),
      lead('looklead', 'Look lead', 'Look', 'You run the look: colours, type and pictures.'),
      P('colours', 'Colour writer', 'You write the colours.', 'sonnet'), P('typist', 'Type writer', 'You set the type.', 'sonnet'), P('pictures', 'Picture editor', 'You crop the pictures.', 'haiku'),
      lead('phonelead', 'Phone lead', 'Phone', 'You run the phone app.', { autocompact: 600_000 }), P('phonedev', 'Phone developer', 'You build the phone’s screens.', 'fable'),
      lead('checklead', 'Checks lead', 'Checks', 'You run the last checks.'), P('tester', 'Tester', 'You try everything once more.', 'sonnet'), P('reader', 'Code reader', 'You read the code.', 'opus'),
    ],
    nodes: [node('start', 'start'), runs('dir', ['plan', 'Plan'], ['owner', 'Owner'], ['shop', 'Shop'], ['look', 'Look'], ['phone', 'Phone'], ['checks', 'Checks']), node('end', 'end'),
      does('planner'), node('askorder', 'ask', { label: 'Ask me', ask: { prompt: 'Which fruit goes on the first page?', replies: [{ id: 'pears', label: 'Pears' }, { id: 'plums', label: 'Plums' }, { id: 'both', label: 'Both' }] } }),
      runs('shoplead', ['window', 'Window'], ['basket', 'Basket'], ['prices', 'Prices']), does('windowdev'), does('shopreader'), yesno('okwindow', 'Does the window look as it was drawn?', 'shopreader', { review: true }), does('basketdev'), does('pricedev'),
      does('shoptester'), yesno('okshop', 'Can a crate be bought from start to end?', 'shoptester'),
      runs('looklead', ['colours', 'Colours'], ['type', 'Type'], ['pictures', 'Pictures']), does('colours'), does('typist'), does('pictures'),
      runs('phonelead', ['screens', 'Screens']), does('phonedev'),
      { ...runs('checklead', ['try', 'Try it'], ['read', 'Read it']), runsOn: 'Studio PC' }, does('tester'), does('reader')],
    edges: wire('start>dir', 'dir:finish>end', 'dir:plan>planner', 'planner>dir', 'dir:owner>askorder', 'askorder:pears>dir', 'askorder:plums>dir', 'askorder:both>dir',
      'dir:shop>shoplead', 'shoplead:window>windowdev', 'windowdev>shopreader', 'shopreader>okwindow', ['okwindow:no>windowdev', { maxRounds: 3, requireNote: true, noteLabel: 'What to change' }], 'okwindow:yes>shoplead',
      'shoplead:basket>basketdev', 'basketdev>shoplead', 'shoplead:prices>pricedev', 'pricedev>shoplead', 'shoplead:finish>shoptester', 'shoptester>okshop', 'okshop:yes>dir', ['okshop:no>shoplead', { maxRounds: 2, requireNote: true, noteLabel: 'What failed' }],
      'dir:look>looklead', 'looklead:colours>colours', 'colours>looklead', 'looklead:type>typist', 'typist>looklead', 'looklead:pictures>pictures', 'pictures>looklead', 'looklead:finish>dir',
      'dir:phone>phonelead', 'phonelead:screens>phonedev', 'phonedev>phonelead', 'phonelead:finish>dir',
      'dir:checks>checklead', 'checklead:try>tester', 'tester>checklead', 'checklead:read>reader', 'reader>checklead', 'checklead:finish>dir'),
    // Once a day: the Director's wake-ups stay out of the pictures.
    settings: { tickMinutes: 1440 },
  };
}
/** A small one, with a question for you beside the work. */
function repair() {
  return {
    name: 'Small repair', description: 'One developer, one reviewer, and a word from you.',
    roster: [{ ...DIRECTOR, persona: 'You see a small repair through.' }, P('fixer', 'Developer', 'You repair one thing at a time.', 'sonnet'), P('looker', 'Reviewer', 'You read the repair.', 'opus')],
    nodes: [node('start', 'start'), runs('dir', ['repair', 'Repair'], ['word', 'Your word']), node('end', 'end'), does('fixer'), does('looker'), yesno('ok', 'Is the repair right?', 'looker'),
      node('word', 'ask', { label: 'Ask me', ask: { prompt: 'The kiln’s page says 1,240 °C and its label 1,220 °C. Which is right?', replies: [{ id: 'page', label: '1,240 °C' }, { id: 'label', label: '1,220 °C' }, { id: 'look', label: 'I will look' }] } })],
    edges: wire('start>dir', 'dir:finish>end', 'dir:repair>fixer', 'fixer>looker', 'looker>ok', ['ok:no>fixer', { maxRounds: 3 }], 'ok:yes>dir', 'dir:word>word', 'word:page>dir', 'word:label>dir', 'word:look>dir'),
    settings: { autoRecover: false, tickMinutes: 1440 },
  };
}
/** Every other kind of step: which parts, a join, a wait, a note. A skill nobody has and a PC nobody joined are its warnings. */
function catalogue(secrets) {
  return {
    name: 'Season catalogue', description: 'The printed catalogue: words and pictures at once, then the printer.',
    roster: [{ ...DIRECTOR, persona: 'You see the season’s catalogue to the printer.' }, P('words', 'Writer', 'You write a line for every fruit. Use /house-style.', 'opus', { skills: ['house-style'] }), P('photos', 'Photographer', 'You choose the pictures.', 'sonnet', { runsOn: 'Studio PC' }), P('layout', 'Layout', 'You lay the pages out.', 'sonnet')],
    nodes: [node('start', 'start'), node('dir', 'manager'), node('end', 'end'), node('which', 'decision', { label: 'Which parts?', decision: { kind: 'many', question: 'Which parts of the catalogue change?', options: [{ id: 'words', label: 'Words' }, { id: 'photos', label: 'Pictures' }], answeredBy: 'words' } }),
      does('words'), does('photos'), node('both', 'join', { label: 'Parts done', join: { forkId: 'which' } }), does('layout'), node('proof', 'wait', { label: 'The proof', wait: { kind: 'time', minutes: 90 } }), yesno('good', 'Is the proof good?', 'layout')],
    edges: [...wire('start>dir', 'dir:finish>end', 'dir>which', 'which:words>words', 'which:photos>photos', 'which:none>both', 'words>both', 'photos>both', 'both>layout', 'layout>proof', 'proof>good', ['good:no>which', { maxRounds: 3, requireNote: true, noteLabel: 'What to change' }], ['good:yes>dir', { maxRounds: 5 }]),
      { id: 'n1', kind: 'note', source: 'dir', target: 'layout', noteLabel: 'The paper size' }],
    settings: { secrets, caps: { maxHandoffs: 60, maxMinutes: 240 } },
  };
}
/** One that cannot start yet. */
function unfinished() {
  return {
    name: 'Harvest calendar', description: 'Not finished yet.',
    roster: [{ ...DIRECTOR }, P('picker', 'Picker', '', '')],
    nodes: [node('start', 'start'), node('dir', 'manager'), node('end', 'end'), does('picker'), yesno('ripe', '', null)],
    edges: wire('start>dir', 'dir:finish>end', 'dir>ripe', 'ripe:yes>picker'),
  };
}
const IDS = { site: 'f_shots_site', repair: 'f_shots_repair', catalogue: 'f_shots_catalogue', unfinished: 'f_shots_unfinished' };

// ─── The runs, made in a process of their own ───
async function makeRuns(data, D) {
  // Every clock of this process is the one that is set, the runner's own time limits and git's dates with it.
  const Real = Date, now = Date.now(); let clock = now;
  const set = (t) => { clock = t; process.env.GIT_AUTHOR_DATE = process.env.GIT_COMMITTER_DATE = new Real(t).toISOString(); };
  globalThis.Date = new Proxy(Real, { construct: (T, a) => (a.length ? new T(...a) : new T(clock)), apply: () => new Real(clock).toString(), get: (T, k) => (k === 'now' ? () => clock : T[k]) });
  const { createFactoryRunner } = await import('../../../src/factory-runner.js');
  const { fakeTeam } = await import('../../../scripts/factory-fixtures.mjs');
  const { getProject } = await import('../../../src/project-store.js');
  const { getFactory } = await import('../../../src/factory-store.js');
  const team = fakeTeam({});
  const spent = new Map();
  team.agents.usage = (id) => spent.get(id) || { costUsd: 0, turns: 0, durationMs: 0 };
  const runner = createFactoryRunner({ dataDir: data, agents: team.agents, getProject, getFactory, settleMs: DAY });
  runner.load?.();
  const nap = (ms) => new Promise((r) => setTimeout(r, ms));

  const start = async (project, factoryId, ago, cr, more = {}) => {
    set(now - ago);
    const r = await runner.startRun({ project, factoryId, cr, ignoreMissingSkills: true, ...more });
    if (!r.ok) throw new Error(`${project}: ${r.error}`);
    const id = r.run.id, read = new Map();
    return {
      id,
      /** After `min` minutes this person hands off; files: what they wrote where they worked. */
      async hand(min, who, payload, files = {}) {
        set(clock + min * MIN);
        // Their step is with them: a message they have not answered yet.
        let s = null;
        for (let i = 0; i < 400 && !(s && s.msgs.length > (read.get(s.id + who) || 0)); i++) { await nap(10); s = [...team.sessions.values()].filter((x) => x.runId === id && x.employeeId === who && x.alive).pop(); }
        if (!s || !s.msgs.length) throw new Error(`${project}: ${who} has no step (${runner.getRun(id).status}) ${runner.getRun(id).error || ''}`);
        read.set(s.id + who, s.msgs.length);
        const at = (s.msgs[s.msgs.length - 1].match(/^Work in: (.+)$/m) || [])[1];
        if (at) for (const [f, text] of Object.entries(files)) { mkdirSync(dirname(join(at, f)), { recursive: true }); writeFileSync(join(at, f), text); }
        const had = spent.get(s.id) || { costUsd: 0, turns: 0, durationMs: 0 };
        spent.set(s.id, { costUsd: Math.round((had.costUsd + 0.11 + 0.043 * min) * 1e4) / 1e4, turns: had.turns + 2 + min, durationMs: had.durationMs + min * MIN });
        const r = await runner.handoff(s.id, payload);
        if (r && r.ok === false) throw new Error(`${project}: ${who}: ${r.error}`);
        team.emit(s.id, { type: 'state', state: 'working' }); team.emit(s.id, { type: 'state', state: 'idle' });
        await nap(30);
      },
      act: async (min, fn) => { set(clock + min * MIN); const r = await fn(); if (r && r.ok === false) throw new Error(`${project}: ${r.error}`); await nap(30); },
    };
  };
  const send = (...list) => list.map(([branch, message]) => ({ branch, message }));
  const CR = (title, goal, expected, ...done) => ({ title, sections: { goal, expected, done: done.join('\n') } });

  // Orchard's past: merged, stopped, and a small one kept on its branch.
  const old = await start('orchard', IDS.repair, 5 * DAY, CR('The opening hours are an hour off', 'The page says the orchard opens at nine.', 'It says eight, all summer.', 'The page says eight', 'The tests pass'));
  await old.hand(2, 'manager', { summary: 'One repair.', send: send(['Repair', 'The hours are in src/hours.js.']) });
  await old.hand(9, 'fixer', { summary: 'Eight in summer, nine in winter.' }, { 'src/hours.js': "export const opens = (month) => (month > 3 && month < 10 ? '08:00' : '09:00');\n" });
  await old.hand(4, 'looker', { summary: 'Right, and tested.', answers: { ok: 'yes' } });
  await old.hand(1, 'manager', { summary: '## The hours are right\n\nEight in summer, nine in winter.', finish: true });
  await old.act(6, () => runner.finishAction(old.id, 'merge', {}));
  const gone = await start('orchard', IDS.site, 3 * DAY, CR('Draw the orchard’s map', 'Visitors walk past the plum trees.', 'A map with every row on it.', 'Every row is on the map'));
  await gone.hand(3, 'manager', { summary: 'A plan first.', send: send(['Plan', 'Where the rows are.']) });
  await gone.hand(11, 'planner', { summary: 'Fourteen rows, in docs/rows.md.' }, { 'docs/rows.md': '# Rows\n\nFourteen, from the gate to the pond.\n' });
  await gone.act(5, () => runner.stopRun(gone.id));

  // The one at work: Plan and Look are back, Shop is at its window's second round, Phone is out.
  const again = website().edges.find((e) => e.source === 'okwindow' && e.sourceHandle === 'no').id;
  const site = await start('orchard', IDS.site, 55 * MIN, CR('Sell a crate of pears', 'The page shows the pears but nobody can buy them.', 'A crate can be bought in three presses, on a phone too.', 'A crate can be bought from start to end', 'The prices are the season’s', 'It works on a phone', 'The tests pass'));
  await site.hand(2, 'manager', { summary: 'A plan first, and one question for you.', send: send(['Plan', 'What the shop needs, in one page.'], ['Owner', 'Ask which fruit goes first.']) });
  await site.act(3, () => { const t = runner.getRun(site.id).tokens.find((x) => x.status === 'ask'); return runner.askReply(site.id, t.id, 'pears', 'Pears first, plums in August.'); });
  await site.hand(1, 'manager', { summary: 'Pears first.' });
  await site.hand(9, 'planner', { summary: 'A window, a basket and the prices; the phone shows the same page.' }, { 'docs/shop.md': '# The shop\n\nA window, a basket and the prices.\n' });
  await site.hand(2, 'manager', { summary: 'Shop, Look and Phone at once.', send: send(['Shop', 'Keep at it: the window first, in src/shop/window.js.'], ['Look', 'The colours of the season, then the pictures.'], ['Phone', 'Keep at it: the shop’s page, in phone/ShopScreen.kt.']) });
  await site.hand(2, 'shoplead', { summary: 'The window and the basket now, the prices after.', send: send(['Window', 'Keep at it: three crates in a row, in src/shop/window.js.'], ['Basket', 'Keep at it: a basket that is kept when they lose the connection, in src/shop/basket.js.']) });
  await site.hand(1, 'looklead', { summary: 'Colours and pictures.', send: send(['Colours', 'Pear green, plum and straw.'], ['Pictures', 'The crates, cut square.']) });
  await site.hand(1, 'phonelead', { summary: 'One screen.', send: send(['Screens', 'Keep at it: the shop’s page, in phone/ShopScreen.kt.']) });
  await site.hand(11, 'colours', { summary: 'Three colours and their dark twins.' }, { 'src/look/colours.css': ':root { --pear: #a8b545; --plum: #6b3a5b; --straw: #e6d3a3; }\n' });
  await site.hand(1, 'looklead', { summary: 'The colours are right; the pictures are out.' });
  await site.hand(8, 'windowdev', { summary: 'Three crates in a row, two on a phone.' }, { 'src/shop/window.js': "export const window = (crates) => crates.slice(0, 3).map((c) => `<li>${c.name}</li>`).join('');\n" });
  await site.hand(2, 'pictures', { summary: 'Nine pictures, cut square.' }, { 'src/look/pictures.md': 'Nine crates, 800 by 800.\n' });
  await site.hand(8, 'shopreader', { summary: 'The third crate is cut off at 390.', answers: { okwindow: 'no' }, notes: { [again]: 'Keep at it: two crates in a row on a phone, in src/shop/window.js.' }, findings: [{ text: 'The third crate is cut off on a phone', where: 'src/shop/window.js:1', blocking: true }, { text: 'The names could be a size larger', where: 'src/shop/window.js:1', blocking: false }] });
  await site.hand(1, 'looklead', { summary: 'The look is ready: colours and pictures.', finish: true });
  await site.hand(2, 'manager', { summary: 'The look is in. Shop and Phone are still out.' });

  // Kiln: a permission of the developer's and a question, both for you.
  const kiln = await start('kiln', IDS.repair, 23 * MIN, CR('The kiln’s temperature is wrong', 'The page and the label differ.', 'One temperature, everywhere.', 'The page and the label agree'));
  await kiln.hand(22, 'manager', { summary: 'The repair, and a question for you.', send: send(['Repair', 'The page is in src/kiln.js. You need permission to clean the build folder first.'], ['Your word', 'Which temperature is right.']) });
  // Ferry: at work, and paused once it runs again.
  const ferry = await start('ferry', IDS.repair, 18 * MIN, CR('The last ferry is missing', 'The list ends at ten.', 'The 23:15 is on it.', 'The 23:15 is on the list'));
  await ferry.hand(3, 'manager', { summary: 'One repair.', send: send(['Repair', 'Keep at it: the times are in src/ferry.js.']) });
  await ferry.hand(14, 'fixer', { summary: 'The 23:15 is on the list.' }, { 'src/ferry.js': "export const ferries = ['07:00', '12:30', '18:00', '23:15'];\n" });
  // Loom: at work when the server went away, and nobody has recovered it.
  const loom = await start('loom', IDS.repair, 3 * HOUR, CR('The loom’s pattern repeats too soon', 'The pattern starts again after four rows.', 'It starts again after eight.', 'Eight rows before it repeats'));
  await loom.hand(41, 'manager', { summary: 'One repair.', send: send(['Repair', 'The pattern is in src/pattern.js.']) });
  // Mill: done, and waiting for what you decide.
  const mill = await start('mill', IDS.repair, 4 * HOUR, CR('The mill grinds on Sundays', 'The page offers Sunday.', 'Six days, no Sunday.', 'Sunday is not offered'));
  await mill.hand(2, 'manager', { summary: 'One repair.', send: send(['Repair', 'The days are in src/mill.js.']) });
  await mill.hand(12, 'fixer', { summary: 'Six days, and a line that says why.' }, { 'src/mill.js': "export const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];\n", 'docs/days.md': 'The mill rests on Sunday.\n' });
  await mill.hand(5, 'looker', { summary: 'Right.', answers: { ok: 'yes' } });
  await mill.hand(2, 'manager', { summary: '## Sunday is off the list\n\nThe page offers six days, and says that the mill rests on Sunday.\n\n- `src/mill.js`: the days\n- `docs/days.md`: why', finish: true });
  await nap(200);
  const made = { site: site.id, kiln: kiln.id, ferry: ferry.id, loom: loom.id, mill: mill.id, merged: old.id, stopped: gone.id };
  for (const [k, id] of Object.entries(made)) console.log(k, id, runner.getRun(id).status);
  writeFileSync(join(D, 'shots-4a.json'), JSON.stringify(made));
  process.exit(0);
}

// ─── Before the server starts ───
const PDF = () => {
  const objs = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 420 300]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>',
    (() => { const s = 'BT /F1 22 Tf 40 230 Td (Prices of the season) Tj /F1 13 Tf 0 -40 Td (Pears, a crate   18.00) Tj 0 -22 Td (Plums, a crate   21.50) Tj ET'; return `<</Length ${s.length}>>stream\n${s}\nendstream`; })(), '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'];
  let out = '%PDF-1.4\n'; const at = [];
  objs.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj${o}endobj\n`; });
  const x = out.length;
  return Buffer.from(`${out}xref\n0 6\n0000000000 65535 f \n${at.map((n) => String(n).padStart(10, '0') + ' 00000 n \n').join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${x}\n%%EOF\n`, 'latin1');
};
const PROJECTS = [['orchard', 'Orchard'], ['kiln', 'Kiln'], ['ferry', 'Ferry'], ['loom', 'Loom'], ['mill', 'Mill'], ['clash', 'Clash'], ['attic', 'Attic']];

export async function before({ D, data, now, put, git, seed, registerProject }) {
  const src = (p) => new URL('../../../src/' + p, import.meta.url);
  for (const [alias, name] of PROJECTS) {
    const dir = join(D, alias);
    put(dir, 'README.md', `# ${name}\n\n${{ orchard: 'Pears and plums, sold by the crate.', attic: 'Old papers, in no repository.' }[alias] || `The ${name.toLowerCase()}’s own page.`}\n`);
    if (alias !== 'attic' && alias !== 'clash') {
      put(dir, 'package.json', JSON.stringify({ name: alias, private: true, type: 'module', scripts: { test: 'node --test' } }, null, 2) + '\n');
      put(dir, '.gitignore', '.crundi/\n.claude/\ncrundi_attachments/\nnode_modules/\n');
    }
    if (alias === 'orchard') orchardFiles(dir, put);
    if (alias !== 'attic') { git(dir, ['init', '-q', '-b', 'main']); git(dir, ['config', 'user.name', 'Ada Lovelace']); git(dir, ['config', 'user.email', 'ada@example.com']); git(dir, ['add', '.']); git(dir, ['commit', '-q', '-m', `Start ${name}`], now - 9 * DAY); }
    const r = registerProject(alias, dir, name); if (r && r.ok === false) throw new Error(r.error);
  }
  clash(join(D, 'clash'), { put, git, now });

  // ─── Git: the owner's try, and a hook that never lets these two messages through ───
  seed('seed-git-try.mjs', data, 'try', D);
  const hook = join(D, 'gitproj', '.git', 'hooks', 'commit-msg');
  mkdirSync(dirname(hook), { recursive: true });
  writeFileSync(hook, '#!/bin/sh\ncase "$(cat "$1")" in\n*slowly*) sleep 45; exit 1;;\n*unread*) echo "src/server.js:20: the step has no test" >&2; echo "1 problem, nothing was committed" >&2; exit 1;;\nesac\n', { mode: 0o755 });

  // ─── The factories, with the lock of a secret of delivery 1's ───
  const { normalizeFactory, layoutFactory } = await import(src('factory-model.js'));
  let secrets = []; try { secrets = JSON.parse(readFileSync(join(data, 'secrets.json'), 'utf8')).secrets; } catch { /* none */ }
  const lock = secrets.filter((s) => s.name === 'STRIPE_TEST_KEY').map((s) => s.id);
  for (const [k, def, ago] of [['site', website(), 12], ['repair', repair(), 30], ['catalogue', catalogue(lock), 2], ['unfinished', unfinished(), 1]]) {
    const n = layoutFactory(normalizeFactory(def)), at = iso(now - ago * DAY);
    put(data, `factories/${IDS[k]}.json`, JSON.stringify({ id: IDS[k], name: n.name, description: n.description, version: 1, createdAt: at, updatedAt: at, settings: n.settings, roster: n.roster, nodes: n.nodes, edges: n.edges }, null, 2) + '\n');
  }

  // ─── The runs ───
  execFileSync(process.execPath, [fileURLToPath(import.meta.url), '--runs', data, D], { stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, DATA_DIR: data, FACTORY_WORKTREES_DIR: join(D, 'worktrees') } });
  const made = JSON.parse(readFileSync(join(D, 'shots-4a.json'), 'utf8'));

  // One change that is not committed, for the diff among Files' windows.
  put(join(D, 'orchard'), 'src/weather.js', "// A night is a night of frost from zero down.\nexport const frost = (nights) => nights.filter((n) => n.low <= 0);\n");

  await board(data, now, made, { put, src });
}

/** What Files shows: folders, a page of code, words, a picture, a PDF, and one file past what it opens. */
function orchardFiles(dir, put) {
  const crates = ['Conference pears', 'Comice pears', 'Victoria plums', 'Damsons', 'Bramley apples', 'Quinces'];
  put(dir, 'src/shop/crates.js', `// The crates of the season, and what is left of each.\nexport const crates = [\n${crates.map((n, i) => `  { name: '${n}', kilos: ${[12, 12, 10, 8, 14, 9][i]}, price: ${[18, 19.5, 21.5, 24, 14, 26][i].toFixed(2)}, left: ${[31, 8, 0, 12, 44, 5][i]} },`).join('\n')}\n];\n\n/** The crates that can still be bought, the cheapest first. */\nexport function forSale(list = crates) {\n  return list\n    .filter((c) => c.left > 0)\n    .sort((a, b) => a.price - b.price);\n}\n\n/** A price as the page shows it. */\nexport const shown = (price) => price.toFixed(2).replace('.', ',');\n\nexport function total(basket) {\n  let sum = 0;\n  for (const { crate, count } of basket) {\n    sum += crate.price * count;\n  }\n  return sum;\n}\n`);
  put(dir, 'src/shop/page.js', "import { forSale, shown } from './crates.js';\n\nexport const page = () => `<ul>${forSale().map((c) => `<li>${c.name}: ${shown(c.price)}</li>`).join('')}</ul>`;\n");
  put(dir, 'src/server.js', "import { createServer } from 'node:http';\nimport { page } from './shop/page.js';\n\ncreateServer((req, res) => res.end(page())).listen(4320);\n");
  put(dir, 'src/weather.js', "export const frost = (nights) => nights.filter((n) => n.low < 0);\n");
  put(dir, 'test/crates.test.js', "import test from 'node:test';\nimport assert from 'node:assert';\nimport { forSale } from '../src/shop/crates.js';\n\ntest('what is gone is not for sale', () => {\n  assert.ok(forSale().every((c) => c.left > 0));\n});\n");
  put(dir, 'docs/notice.md', '# Notice\n\nThe orchard is closed on the first Monday of the month.\n');
  put(dir, 'docs/picking.md', '# Picking\n\n- Pears: from the last week of August\n- Plums: from the first week of August\n- Quinces: after the first frost\n');
  put(dir, 'docs/letters/2026-spring.txt', 'The bees are back. The first row is in flower.\n');
  put(dir, 'docs/prices.pdf', PDF());
  put(dir, 'public/style.css', ':root {\n  --pear: #a8b545;\n  --plum: #6b3a5b;\n}\n\nbody {\n  color: var(--plum);\n}\n');
  put(dir, 'public/orchard.png', picture(960, 600));
  put(dir, 'data/harvest.csv', 'row,tree,kilos,day\n' + Array.from({ length: 190_000 }, (_, i) => `${1 + (i % 14)},${1 + (i % 40)},${8 + (i % 23)},2026-08-${String(1 + (i % 28)).padStart(2, '0')}`).join('\n') + '\n');
}

/** A merge under way: a file changed on both sides, one deleted on one of them, one added on both, and one already resolved. */
function clash(dir, { put, git, now }) {
  const times = (a, b, c) => `// When the clock in the square rings.\nexport const rings = {\n  morning: '${a}',\n  noon: '12:00',\n  evening: '${b}',\n};\n\nexport function ringsAt(hour) {\n  return Object.values(rings).some((t) => Number(t.slice(0, 2)) === hour);\n}\n\n// How many times it rings.\nexport const strokes = (hour) => ${c};\n`;
  put(dir, 'src/clock.js', times('07:00', '19:00', 'hour % 12 || 12')); put(dir, 'src/chimes.js', "export const chimes = ['low', 'high'];\n"); put(dir, 'docs/keeper.md', '# The keeper\n\nWinds the clock on Mondays.\n');
  git(dir, ['add', '.']); git(dir, ['commit', '-q', '-m', 'The clock and its keeper'], now - 8 * DAY);
  git(dir, ['checkout', '-q', '-b', 'summer-hours']);
  put(dir, 'src/clock.js', times('06:00', '21:00', 'Math.min(hour % 12 || 12, 6)')); put(dir, 'docs/keeper.md', '# The keeper\n\nWinds the clock on Mondays and Thursdays.\n'); put(dir, 'docs/summer.md', '# Summer\n\nThe clock rings from six to nine.\n');
  git(dir, ['rm', '-q', 'src/chimes.js']); git(dir, ['add', '.']); git(dir, ['commit', '-q', '-m', 'Summer hours for the clock'], now - 3 * DAY);
  git(dir, ['checkout', '-q', 'main']);
  put(dir, 'src/clock.js', times('08:00', '20:00', 'hour % 12 || 12')); put(dir, 'src/chimes.js', "export const chimes = ['low', 'high', 'the small one'];\n"); put(dir, 'docs/keeper.md', '# The keeper\n\nWinds the clock on Fridays.\n'); put(dir, 'docs/summer.md', '# Summer\n\nThe clock keeps its hours in summer.\n');
  git(dir, ['add', '.']); git(dir, ['commit', '-q', '-m', 'The clock rings an hour later'], now - 2 * DAY);
  try { git(dir, ['merge', '--no-edit', 'summer-hours']); } catch { /* the conflicts it is for */ }
  put(dir, 'docs/keeper.md', '# The keeper\n\nWinds the clock on Fridays, and on Thursdays in summer.\n');
  git(dir, ['add', 'docs/keeper.md']);
}

/** The board of Orchard: every column, a card with everything on it, one of a status it does not know, the trash. */
async function board(data, now, made, { put, src }) {
  const kanban = await import(src('kanban-store.js')), media = await import(src('media-store.js'));
  const CARDS = [
    ['backlog', 'A page for the bees', 'Eleven hives, and what they gave this year.', [['Count the hives', false], ['A picture of each', false]]],
    ['backlog', 'Quinces after the first frost', '', []],
    ['backlog', 'Post the season’s dates', 'One line a week, from May to October.', []],
    ['todo', 'Prices of the season', 'The plums went up; the pears did not.', [['Plums', true], ['Pears', false], ['Apples', false]]],
    ['todo', 'Say when the gate is closed', 'The first Monday of the month.', []],
    ['in_progress', 'Sell a crate of pears', 'In three presses, on a phone too.', [['The window', true], ['The basket', false], ['The prices', false], ['Try it on a phone', false]]],
    ['in_progress', 'Draw the rows on a map', 'Fourteen rows, from the gate to the pond.', [['Walk them', true], ['Draw them', false]]],
    ['done', 'Opening hours for the summer', 'Eight, not nine.', [['The page', true], ['The sign at the gate', true]]],
    ['done', 'Thank the pickers', '', []],
    ['done', 'A new label for the plum jam', 'With the year on it.', [['The drawing', true]]],
  ];
  const ids = {};
  for (const [status, title, description, todos] of CARDS) {
    const r = kanban.addTask('orchard', { title, description, status, todos: todos.map((t) => t[0]) });
    if (!r.ok) throw new Error(r.error);
    ids[title] = r.task;
    todos.forEach(([, done], i) => { if (done) kanban.updateTodo('orchard', r.task.id, r.task.todos[i].id, { done: true }); });
  }
  const rich = ids['Sell a crate of pears'];
  const svg = (name, a, b) => ({ name, buffer: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 320"><rect width="320" height="320" fill="${a}"/><circle cx="160" cy="176" r="84" fill="${b}"/><path d="M160 92c4-30 22-44 44-48" stroke="#4b3a24" stroke-width="9" fill="none"/></svg>`) });
  for (const f of [svg('pear.svg', '#eef0dc', '#a8b545'), svg('plum.svg', '#efe3ec', '#6b3a5b'), svg('crate.svg', '#f3ead2', '#c79a4b')]) media.addMediaFromBuffer({ ...f, project: 'orchard', link: { type: 'task', taskId: rich.id } });
  media.addMediaFromBuffer({ ...svg('window.svg', '#e4ecef', '#5a7f8c'), project: 'orchard', link: { type: 'todo', taskId: rich.id, todoId: rich.todos[0].id } });
  const mind = await import(src('mindmap-store.js'));
  try { mind.addNode({ text: 'Sell a crate of pears', project: 'orchard', taskId: rich.id }); } catch { /* the card then has no idea linked */ }
  // The trash: a card and a subtask; a card whose status this board does not know.
  const gone = kanban.addTask('orchard', { title: 'A scarecrow with a camera', description: '', status: 'backlog', todos: [] }).task;
  kanban.deleteTask('orchard', gone.id);
  const map = ids['Draw the rows on a map'], extra = kanban.addTodo('orchard', map.id, 'Name the rows'); if (extra.ok) kanban.deleteTodo('orchard', map.id, (extra.todo || extra.task.todos.at(-1)).id);
  const odd = kanban.addTask('orchard', { title: 'Mend the ladder', description: 'The third rung.', status: 'done', todos: [] }).task;
  const file = join(data, 'kanban.json'), all = JSON.parse(readFileSync(file, 'utf8'));
  const mine = all.orchard || all.boards?.orchard; (mine.tasks || []).find((t) => t.id === odd.id).status = 'on-hold';
  writeFileSync(file, JSON.stringify(all, null, 2));
  // Two cards were what started a run: the server reads that from the runs' own journals.
  for (const [run, title, name] of [[made.site, 'Sell a crate of pears', 'Card to To do'], [made.stopped, 'Draw the rows on a map', 'Card to To do'], [made.merged, 'Opening hours for the summer', 'Card to To do']]) {
    const f = join(data, 'factory-runs', run, 'events.jsonl'), lines = readFileSync(f, 'utf8').split('\n'), first = JSON.parse(lines[0]);
    first.trigger = { id: 'trg_0000000000a1', name, source: `card "${title}"`, cardId: ids[title].id };
    writeFileSync(f, [JSON.stringify(first), ...lines.slice(1)].join('\n'));
    rmSync(join(data, 'factory-runs', run, 'run.json'), { force: true });   // the cache of what the journal said before
  }
  // A trigger of each kind.
  const T = (id, more) => ({ id, enabled: true, project: 'orchard', factoryId: IDS.repair, schedule: { at: '09:00', days: [] }, kanban: { status: 'todo' }, needsCards: '', cr: { title: '', sections: {} }, mergeMode: '', ifBusy: 'queue', createdAt: iso(now - 20 * DAY), lastFired: '', history: [], queue: [], seen: [],
    webhook: { key: 'an-invented-key-for-a-picture-000', secret: 'an-invented-secret-for-a-picture-0', auth: 'key', signatureHeader: 'x-crundi-signature', timestampHeader: '', idempotency: '' }, ...more });
  put(data, 'factory-triggers.json', JSON.stringify({ triggers: [
    T('trg_0000000000a1', { name: 'Card to To do', kind: 'kanban', cr: { title: '{{card.title}}', sections: { goal: '{{card.description}}' } }, lastFired: iso(now - 55 * MIN), history: [{ at: iso(now - 55 * MIN), outcome: 'started', source: 'card "Sell a crate of pears"', runId: made.site, title: 'Sell a crate of pears' }] }),
    T('trg_0000000000a2', { name: 'Monday morning prices', kind: 'schedule', schedule: { at: '07:30', days: [1] }, needsCards: 'todo', cr: { title: 'Prices of the week', sections: { goal: 'The prices of this week’s crates.' } }, enabled: false }),
    T('trg_0000000000a3', { name: 'An order that failed', kind: 'webhook', ifBusy: 'manager', webhook: { key: 'an-invented-key-for-a-picture-000', secret: 'an-invented-secret-for-a-picture-0', auth: 'signature', signatureHeader: 'x-orchard-signature', timestampHeader: 'x-orchard-time', idempotency: '{{payload.orderId}}' }, cr: { title: 'Order {{payload.orderId}} failed', sections: { goal: '{{payload.reason}}' } } }),
  ] }, null, 2));
}

// ─── Once it runs ───
export async function after({ call, session }) {
  const D = `/tmp/crundi-devtest-${session.port}`, made = JSON.parse(readFileSync(join(D, 'shots-4a.json'), 'utf8'));
  const run = (id) => call('GET', `/api/factory-runs/get?id=${id}`).then((r) => r.run);
  const until = async (what, fn) => { for (let i = 0; i < 150; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 200)); } throw new Error('never came: ' + what); };
  for (const k of ['site', 'kiln', 'ferry', 'mill']) await call('POST', '/api/factory-runs', { action: 'recover', id: made[k], note: 'Carry on where you were.' });
  await until('Kiln’s permission', async () => (await run(made.kiln)).view.waiting.some((w) => w.kind === 'permission'));
  await call('POST', '/api/factory-runs', { action: 'pause', id: made.ferry });
  const dir = (await run(made.site)).managerChatId;
  // What the runs told the Inbox is not delivery 1's to show.
  const box = await call('GET', '/api/inbox?limit=200').catch(() => ({ items: [] })), mine = (box.items || []).filter((x) => /factor/i.test(`${x.kind} ${x.title} ${x.text}`) && x.at > session.at - 5 * MIN).map((x) => x.id);
  if (mine.length) await call('POST', '/api/inbox/delete', { ids: mine }).catch(() => {});
  return { runSite: made.site, runKiln: made.kiln, runFerry: made.ferry, runLoom: made.loom, runMill: made.mill, director: dir };
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2] === '--runs') await makeRuns(process.argv[3], process.argv[4]);
