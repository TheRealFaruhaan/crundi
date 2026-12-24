// The factory editor (docs/build/redesign-8-4a.md 7, 8 and 15.1's N7), run by test/planning.mjs. A factory with
// departments is opened, edited, saved, walked by the server's Dry run and left; one of 60 steps stands still; and a
// client of its own meets a server without what the newer ones can do. The editor's checks of before
// (test/planning/factories.mjs) are here too. No run is started: any fresh test server does.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { connect, createServer as listen } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { totpNow } from '../../../src/auth-password.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fixture = (n) => JSON.parse(readFileSync(new URL(`../../../android/app/src/test/resources/api/${n}.json`, import.meta.url), 'utf8')).factory;

let T, t, skills;
const F = (p) => p.planningArea?.factories;
const E = (p) => F(p)?.editor;
const DLG = (p) => p.dialog || F(p)?.dialog;
const fx = (...a) => T.act('factories-act', ...a);
const fe = (k, v) => T.act('factories-edit', 'ed', k, v);
const answer = (ok, v = '') => T.ui('dialog-answer', ok ? 'true' : 'false', v);
const now = async () => E(await T.props());
const node = (e, id) => e.nodes.find((n) => n.id === id);
/** The factory as the server has it. */
const kept = async (id) => (await T.api.http('GET', `/api/factories/get?id=${id}`)).body.factory;
const saved = (what = 'it is saved') => T.until(what, (p) => E(p).saveLabel === 'Saved', 10000);
async function create(definition, name) {
  const r = await T.api.http('POST', '/api/factories', { action: 'create', name, definition: { ...definition, name } });
  if (!r.body?.factory?.id) t.check(`${name} is made on the server`, false, r.body);
  return r.body.factory.id;
}
const open = async (id, what) => { await fx('edit', id); return E(await T.until(what, (p) => F(p).sub === 'editor' && E(p)?.state === 'ok' && E(p).id === id, 30000)); };
const back = (what) => fx('e-back').then(() => T.until(what, (p) => F(p).sub === '' && !DLG(p)));
/** A press on a step (or a port) of the canvas, by the pointer. */
async function press(id, port = '') { const at = await T.act('factories-node-at', id, port); await T.mouse('click', at.x, at.y); return at; }

/** What of the editor says why a check failed. */
function brief(p) {
  const e = E(p);
  if (!e) return `editor: none; ${JSON.stringify({ sub: F(p)?.sub, view: F(p)?.view, dialog: DLG(p) })}`;
  const { state, id, name, sel, tab, saveLabel, draft, toast, why, refused, pane, dry } = e;
  return `editor: ${JSON.stringify({ state, id, name, sel, tab, saveLabel, draft, toast, why, refused, ring: e.canvas?.ring, dialog: DLG(p), pane: { ...pane, persona: undefined }, dry: { ...dry, needs: undefined } })}`;
}

// Parts that need nothing of each other; EDITOR_PARTS=dry,idle runs some (each on a server of its own, side by side).
const PARTS = { skeleton, departments, keys, dry, leaving, idle, older };

export async function run(T_, t_) {
  t = t_;
  T = { ...T_, until: async (what, test, ms) => { const p = await T_.until(what, test, ms); if (!p) console.log('  ' + brief(await T_.state())); return p || T_.state(); } };
  // A skill for the "/" menu, in the home folder that tools/stub-server.sh gives its server.
  const home = `/tmp/crundi-devtest-${new URL(T.SERVER).port}-home`;
  skills = existsSync(home);
  if (skills) {
    const dir = join(home, '.claude/skills/catalogue-check');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'SKILL.md'), '---\nname: catalogue-check\ndescription: Reads the catalogue for mistakes\n---\nRead it.\n');
  }
  await T.ui('tab', 'factories');
  await T.until('the library is read', (p) => F(p)?.view === 'library' && !F(p).library.loading);
  const only = (process.env.EDITOR_PARTS || '').split(',').filter(Boolean);
  for (const [name, part] of Object.entries(PARTS)) if (!only.length || only.includes(name)) await part();
}

/** A factory with departments: the Web agent on Fable, with an Auto-compact size. */
async function product(name) {
  const def = fixture('factory-branched');
  Object.assign(def.roster.find((r) => r.id === 'wa'), { model: 'fable', autocompact: 200000 });
  return create(def, name);
}

/** A template and a new factory: the steps, the team, the lines. */
async function skeleton() {
  await fx('use-template', 'tpl_pair');
  const ed = E(await T.until('a template opens in the editor', (p) => F(p)?.sub === 'editor' && E(p)?.state === 'ok' && E(p).nodes.length >= 5 && E(p).pane?.mode === 'settings', 30000));
  t.check('the Director has Finish among its outputs', ed.nodes.find((n) => n.kind === 'manager')?.outs.some((o) => o.label === 'Finish'), ed.nodes);
  const emp = ed.nodes.find((n) => n.kind === 'employee');
  await T.act('factories-node-click', 'e', emp.id);
  await T.until('a step chosen shows its panel', (p) => ['person', 'node'].includes(E(p).pane?.mode) && E(p).sel === 'node:' + emp.id);
  await fe('label', 'Build it');
  await T.until('its new name shows, not saved yet', (p) => node(E(p), emp.id)?.title === 'Build it' && E(p).saveLabel !== 'Saved' && E(p).canUndo);
  await saved('…and it is saved after a moment');
  await fx('e-undo');
  await T.until('undo puts the name back', (p) => node(E(p), emp.id)?.title !== 'Build it' && E(p).canRedo);
  await fx('e-redo');
  await T.until('redo again', (p) => node(E(p), emp.id)?.title === 'Build it');
  const was = node(await now(), emp.id);
  await T.act('factories-node-move', emp.id, '37', '0');
  await T.until('a step moves by the grid', (p) => { const n = node(E(p), emp.id); return n.x !== was.x && n.x % 16 === 0; });
  await fx('e-tab', 'team');
  await T.until('the Team lists the people', (p) => E(p).pane?.mode === 'team' && E(p).pane.people.length >= 2);
  await fx('e-person', 'manager');
  await T.until('the Director\'s persona', (p) => E(p).pane?.mode === 'person' && E(p).pane.persona.length > 20);
  await fx('e-tab', 'issues');
  await T.until('the Issues say it can run', (p) => E(p).pane?.mode === 'issues' && E(p).pane.issuesTitle === 'Ready to run');
  await back('Back saves and shows the library');

  await fx('new');
  await T.until('New factory asks for a name', (p) => (DLG(p)?.fields?.[0] ?? DLG(p))?.value === 'New factory');
  await answer(true, 'Two step');
  const sk = E(await T.until('a new factory has a task, the Director and a result', (p) => E(p)?.state === 'ok' && E(p).name === 'Two step' && E(p).nodes.length === 3));
  const dir = sk.nodes.find((n) => n.kind === 'manager');
  await fx('e-add', 'employee:');
  await T.until('a step for someone new opens the Team', (p) => E(p).nodes.length === 4 && E(p).tab === 'team');
  await fx('e-add-person', 'fullstack');
  const dev = E(await T.until('the new person is on the step', (p) => E(p).people.includes('Developer') && E(p).nodes.some((n) => n.kind === 'employee' && n.title === 'Developer'))).nodes.find((n) => n.kind === 'employee');
  const c1 = await T.act('factories-connect', dir.id, dir.outs.find((o) => o.id !== 'finish').id, dev.id);
  t.check('the Director hands work to the developer', c1?.ok, c1);
  await T.act('factories-connect', dev.id, 'out', dir.id);
  await T.until('back to the Director closes a loop: it gets a limit, said once', (p) => E(p).edges.some((e) => e.label === 'max 3') && /closes a loop/.test(E(p).toast));
  const bad = await T.act('factories-connect', dir.id, 'out', dir.id);
  t.check('a step cannot connect to itself', bad?.ok === false, bad);
  const loop = (await now()).edges.find((e) => e.label === 'max 3');
  await T.act('factories-edge-click', loop.id);
  await T.until('the line\'s panel', (p) => E(p).pane?.mode === 'edge' && E(p).pane.rounds === '3');
  await fe('rounds', '5');
  await T.until('the limit changes', (p) => E(p).edges.some((e) => e.label === 'max 5'));
  await T.until('it saves and can run', (p) => E(p).saveLabel === 'Saved' && !E(p).draft, 10000);
  await fx('e-settings');
  await T.until('the factory\'s settings', (p) => E(p).pane?.mode === 'settings');
  if (skills) {
    // (The box is there once the panel is drawn.)
    for (let i = 0; i < 20 && !(await T.act('factories-slash', 'description', 'Use /cat'))?.ok; i++) await sleep(100);
    await T.until('"/" offers the skills that start so', (p) => E(p).slash?.items?.join() === 'catalogue-check');
    await T.act('factories-slash-pick', 'catalogue-check');
    await T.until('the one picked closes the menu', (p) => !E(p).slash && E(p).pane?.mode === 'settings');
    await saved();
    t.check('…and its name is in the description', (await kept((await now()).id)).description.trim() === 'Use /catalogue-check', (await kept((await now()).id)).description);
  } else console.log('(the server is not tools/stub-server.sh\'s: the "/" menu is not checked)');
  await back('…and back to the library');
}

/** Managers, their branches and Finish, models, Auto-compact, Tidy and undo. */
async function departments() {
  const team = await product('Product team');
  const e = await open(team, 'a factory with departments opens');
  t.check('all its steps are on the canvas', e.canvas.cards === 14 && e.nodes.length === 14, e.canvas);
  t.check('the team stands under its managers', e.team.length === 2 && e.team.some((g) => g.name === 'Mobile'), e.team);
  await T.snap('planning', 'factory-editor-departments');

  await fx('e-person', 'wa');
  await T.until('a person on Fable, with an Auto-compact size', (p) => /Fable/.test(E(p).pane.model) && E(p).pane.compact === '200k');
  await fe('persona', 'Builds the web pages.');
  await saved();
  let f = await kept(team);
  const wa = f.roster.find((r) => r.id === 'wa');
  t.check('Fable and the size are kept by another field\'s change', wa.model === 'fable' && wa.autocompact === 200000 && wa.persona === 'Builds the web pages.', wa);
  await fe('autocompact', '300000');
  await saved('another size is saved');
  t.check('…as a number', (await kept(team)).roster.find((r) => r.id === 'wa').autocompact === 300000);

  await fx('e-role', 'manager');
  await T.until('the person is a manager, who has no branch yet', (p) => node(E(p), 'wa').kind === 'manager' && /^Manager of/.test(E(p).pane.kindLabel) && E(p).pane.branches.length === 0);
  await fx('e-branch-add');
  await T.until('a branch', (p) => E(p).pane.branches.length === 1);
  await fx('e-branch-add');
  const two = E(await T.until('and another', (p) => E(p).pane.branches.length === 2)).pane.branches;
  await T.snap('planning', 'factory-editor-manager');
  await fx('e-branch-remove', two[1].id);
  await T.until('…which goes again', (p) => E(p).pane.branches.length === 1 && E(p).pane.branches[0].id === two[0].id);
  await saved();
  f = await kept(team);
  t.check('the server has the manager', f.nodes.find((x) => x.id === 'wa').type === 'manager' && f.roster.find((r) => r.id === 'wa').role === 'manager');

  await T.act('factories-node-click', 'e', 'lead');
  await T.until('a manager\'s step says where its Finish goes', (p) => E(p).pane?.mode === 'person' && /Director/.test(E(p).pane.finish));
  await fx('e-finish-to', '+');
  const on = E(await T.until('a step after its Finish', (p) => E(p).nodes.length === 15 && E(p).edges.some((x) => x.source === 'lead' && x.handle === 'finish' && x.target !== 'dir')));
  const after = on.edges.find((x) => x.source === 'lead' && x.handle === 'finish').target;
  t.check('…which comes back to the Director', on.edges.some((x) => x.source === after && x.target === 'dir'), on.edges);
  await fx('e-undo');
  await T.until('undo takes the step and its lines back at once', (p) => E(p).nodes.length === 14 && E(p).edges.some((x) => x.source === 'lead' && x.handle === 'finish' && x.target === 'dir'));

  const at = (x) => x.nodes.map((q) => [q.id, q.x, q.y].join()).join(' ');
  const before = at(await now());
  await fx('e-tidy');
  await T.until('Tidy lays the steps out', (p) => at(E(p)) !== before);
  await sleep(500); await T.snap('planning', 'factory-editor-tidy');
  await fx('e-undo');
  await T.until('…and one undo puts them all back', (p) => at(E(p)) === before);
  await fx('e-fold-all', 'close');
  await T.until('the departments close', (p) => E(p).canvas.closed.length === 2 && E(p).canvas.cards < 14);
  await fx('e-fold-all', 'open');
  await T.until('…and open', (p) => E(p).canvas.closed.length === 0 && E(p).canvas.cards === 14);
  await saved();
  await back('back to the library');
}

/** The keyboard on the canvas (8.4), and a step chosen by the pointer. */
async function keys() {
  await open(await product('Keys'), 'a factory to work on by the keyboard');
  await fx('cv-fit');
  await sleep(600);
  await press('uia');
  await T.until('a press on a card chooses it', (p) => E(p).sel === 'node:uia' && E(p).canvas.selected === 'uia');
  const x0 = node(await now(), 'uia').x;
  await T.key('Right');
  await T.until('an arrow moves it by 16', (p) => node(E(p), 'uia').x === x0 + 16);
  await T.key('z', ['ctrl']);
  await T.until('Ctrl+Z takes that back', (p) => node(E(p), 'uia').x === x0);
  await T.key('z', ['ctrl', 'shift']);
  await T.until('Ctrl+Shift+Z does it again', (p) => node(E(p), 'uia').x === x0 + 16);
  await T.key('z', ['ctrl']);
  await T.key('y', ['ctrl']);
  await T.until('…and so does Ctrl+Y', (p) => node(E(p), 'uia').x === x0 + 16);
  await T.key('s', ['ctrl']);
  await T.until('Ctrl+S saves at once', (p) => E(p).saveLabel === 'Saved', 1000);
  await fx('e-tab', 'team');
  await T.until('the Team stands in the side', (p) => E(p).tab === 'team');
  await T.key('Escape');
  await T.until('Esc closes it alone', (p) => E(p).tab === 'edit' && E(p).sel === 'node:uia');
  await T.key('Tab');
  const ring = E(await T.until('Tab goes to the next step', (p) => E(p).canvas.ring && E(p).canvas.ring !== 'uia')).canvas.ring;
  await T.key('Enter');
  await T.until('Enter chooses it', (p) => E(p).sel === 'node:' + ring);
  await T.key('Escape');
  await T.until('Esc lets it go', (p) => E(p).sel === '' && F(p).sub === 'editor');
  await press('uir');
  await T.until('another step', (p) => E(p).sel === 'node:uir');
  await T.key('Delete');
  await T.until('Delete takes it and its lines away', (p) => !node(E(p), 'uir') && !E(p).edges.some((x) => x.source === 'uir' || x.target === 'uir'));
  await T.key('z', ['ctrl']);
  await T.until('Ctrl+Z brings both back', (p) => node(E(p), 'uir') && E(p).edges.some((x) => x.target === 'uir'));
  // A line by the pointer, from a port onto a card.
  const n = (await now()).edges.length, a = await T.act('factories-node-at', 'uia', 'out'), b = await T.act('factories-node-at', 'wr', '');
  await T.mouse('drag', a.x, a.y, { toX: b.x, toY: b.y, steps: 12 });
  await T.until('a line pulled from a port onto a card joins them', (p) => E(p).edges.length >= n && E(p).edges.some((x) => x.source === 'uia' && x.target === 'wr'));
  await fx('e-undo');
  await T.until('…undone', (p) => !E(p).edges.some((x) => x.source === 'uia' && x.target === 'wr') && E(p).edges.length === n);
  await saved();
  await back('back to the library');
}

/** The Dry run: each step is the server's. */
async function dry() {
  const e = await open(await product('Walked'), 'a factory to walk');
  if (e.draft) t.check('the factory can run', false, e.pane);
  await fx('e-tab', 'dry');
  await T.until('the Dry run\'s panel', (p) => E(p).tab === 'dry' && !E(p).dry.on);
  await fx('e-dry-start');
  let d = E(await T.until('the Director has the work', (p) => E(p).dry.on && !E(p).dry.busy && E(p).dry.tokens.some((x) => x.nodeId === 'dir'))).dry;
  const tk = d.tokens.find((x) => x.nodeId === 'dir').id;
  await fx('e-dry-branch', tk, 'web');
  await fx('e-dry-handoff', tk, '');
  d = E(await T.until('it is handed on and written down', (p) => !E(p).dry.busy && E(p).dry.handoffs >= 1 && E(p).dry.tokens.some((x) => x.nodeId === 'wa' && x.status === 'work'))).dry;
  t.check('the log says who had it', d.log.length >= 2 && d.log.some((l) => /handed off|sent/i.test(l)), d.log);
  t.check('the line it took is counted', d.edgeCounts?.eWeb === 1, d.edgeCounts);
  await T.snap('planning', 'factory-editor-dry');
  const n = (await now()).nodes.length;
  await fx('e-delete'); await fx('e-add', 'wait');
  t.check('nothing on the canvas is changed in it', (await now()).nodes.length === n && (await now()).dry.on);
  t.check('…and the left column says why, its rows and Add a person off', (await T.ui('find', 'Nothing can be added during a dry run. End it first.'))?.ok === true);
  // The whole editor is held, not only the palette: a step still opens, its fields say why, and neither a box typed
  // into nor Undo changes anything.
  await T.act('factories-node-click', 'e', 'wa');
  await T.until('a step still opens during a dry run', (p) => E(p).pane?.mode === 'node' && E(p).sel === 'node:wa');
  t.check('…its fields say why nothing changes', (await T.ui('find', 'Nothing can be changed during a dry run. End it first.'))?.ok === true);
  const was = (await now()).nodes.find((x) => x.id === 'wa')?.title;
  await fe('label', 'Renamed in a dry run'); await fx('e-undo');
  t.check('…a box typed into, or Undo, changes nothing', (await now()).nodes.find((x) => x.id === 'wa')?.title === was && (await now()).dry.on, (await now()).nodes.find((x) => x.id === 'wa'));
  await fx('e-dry-end');
  await T.until('End leaves it', (p) => !E(p).dry.on);
  await back('back to the library');
}

/** Leaving, a refused save, and a factory changed by someone else. */
async function leaving() {
  const team = await product('First');
  await open(team, 'a factory to leave');
  await fe('name', 'First, renamed');
  const pair = await product('Second');
  await fx('edit', pair);
  await T.until('another factory opened over an edit: the edit is saved first', (p) => E(p)?.state === 'ok' && E(p).id === pair, 15000);
  t.check('…and is on the server', (await kept(team)).name === 'First, renamed');
  // Changed elsewhere: nothing of it is sent until it is reloaded.
  const own = await kept(pair);
  await T.api.http('POST', '/api/factories', { action: 'save', id: pair, definition: { ...own, name: 'Named elsewhere' }, baseVersion: own.version });
  await fe('name', 'Named here');
  await T.until('it says Changed elsewhere', (p) => E(p).saveLabel === 'Changed elsewhere', 10000);
  await fe('name', 'Named here too');
  await sleep(1600);
  const cf = await now();
  t.check('…and stays so while the typing goes on', cf.saveLabel === 'Changed elsewhere' && cf.name === 'Named here too' && (await kept(pair)).name === 'Named elsewhere', cf);
  await T.snap('planning', 'factory-editor-conflict');
  await fx('e-reload');
  await T.until('Reload shows the other version', (p) => E(p).saveLabel === 'Saved' && E(p).name === 'Named elsewhere', 10000);
  await fe('name', 'Named last');
  await fx('view', 'library');
  await fx('edit', pair);
  await T.until('left and opened again, the edit is in it', (p) => E(p)?.state === 'ok' && E(p).name === 'Named last' && E(p).saveLabel === 'Saved', 10000);
  // Refused: the server's words whole, and Back asks.
  await T.api.http('POST', '/api/factories', { action: 'delete', id: pair });
  await fe('name', 'Gone elsewhere');
  await T.until('the server\'s refusal is shown whole', (p) => E(p).saveLabel === 'Not saved' && /Factory not found/.test(E(p).toast + E(p).why), 10000);
  await fx('e-back');
  await T.until('Back asks before it lets go of an edit', (p) => F(p).sub === 'editor' && DLG(p)?.title === 'Leave without saving?' && /Factory not found/.test(DLG(p).intro) && DLG(p).ok === 'Leave without saving' && DLG(p).cancel === 'Stay');
  await T.snap('planning', 'factory-editor-leave');
  await answer(false);
  await T.until('Stay keeps the editor and the words', (p) => !DLG(p) && F(p).sub === 'editor' && E(p).saveLabel === 'Not saved' && E(p).name === 'Gone elsewhere');
  await fx('edit', team);
  await T.until('…and another factory asks too', (p) => !!DLG(p) && E(p).id === pair);
  await answer(false);
  await T.until('Stay again', (p) => !DLG(p) && E(p).id === pair && E(p).name === 'Gone elsewhere');
  await fx('e-back');
  await T.until('…asked again', (p) => !!DLG(p));
  await answer(true);
  await T.until('Leave without saving shows the library', (p) => F(p).sub === '');
}

/** Sixty steps in six branches, done by forty people: nothing is drawn while nobody touches it. */
function sixty() {
  const base = fixture('factory-branched');
  const [start, dir, end] = ['start', 'dir', 'end'].map((id) => base.nodes.find((n) => n.id === id));
  const line = (source, sourceHandle, target) => ({ id: `${source}_${sourceHandle}_${target}`, kind: 'flow', source, sourceHandle, target, requireNote: false, noteLabel: '', maxRounds: 0 });
  const nodes = [start, { ...dir, branches: [] }, end], edges = [line('start', 'out', 'dir'), line('dir', 'finish', 'end')], roster = [base.roster[0]];
  const like = base.nodes.find((n) => n.type === 'employee'), person = base.roster.find((r) => r.id === like.employeeId);
  for (let i = 0; i < 57; i++) {
    const id = `s${i}`, b = i % 6, row = Math.floor(i / 6);
    nodes.push({ ...like, id, label: `Step ${i + 1}`, employeeId: `s${i < 40 ? i : i - 36}`, position: { x: b * 256, y: 160 + row * 112 } });
    if (i < 40) roster.push({ ...person, id, name: `Person ${i + 1}` });
    if (row) edges.push(line(`s${i - 6}`, 'out', id)); else { nodes[1].branches.push({ id: `b${b}`, name: `Part ${b + 1}` }); edges.push(line('dir', `b${b}`, id)); }
    if (i + 6 >= 57) edges.push(line(id, 'out', 'dir'));
  }
  return { ...base, nodes, edges, roster };
}
async function idle() {
  const id = await create(sixty(), 'Sixty');
  const e = await open(id, 'a factory of 60 steps opens');
  t.check('all of them, and it can run', e.nodes.length === 60 && e.canvas.cards === 60 && !e.draft, [e.canvas, e.bad]);
  await T.act('factories-node-click', 'e', 's10');
  await T.until('a step chosen', (p) => E(p).sel === 'node:s10');
  await T.snap('planning', 'factory-editor-sixty');
  await T.settle(700, 8000);
  const drew = async (ms, f) => { const a = (await T.state()).renders || {}, m = T.frames.mark(); await f?.(); await sleep(ms); const b = (await T.state()).renders || {}; return { frames: T.frames.since(m).frames, views: Object.fromEntries(Object.keys(b).map((k) => [k, b[k] - (a[k] || 0)]).filter(([, n]) => n)) }; };
  const still = await drew(3000);
  t.check('left alone for 3 seconds, nothing is drawn', still.frames === 0 && !Object.keys(still.views).length, still);
  const at = { x: e.canvas.left + e.canvas.w - 24, y: e.canvas.top + 24 };
  // The first turn of the wheel may move the recorded ground; the ones after stay inside it.
  await T.mouse('move', at.x, at.y); await T.mouse('wheel', at.x, at.y, { dy: 1 }); await T.settle(500, 4000);
  const pan = await drew(400, async () => { for (let i = 0; i < 5; i++) { await T.mouse('wheel', at.x, at.y, { dy: 2 }); await sleep(40); } });
  t.check('a small pan draws none of the steps again', !pan.views['canvas-content'] && !pan.views['canvas-ground'], pan);
  t.check('…and none of the panels', !Object.keys(pan.views).some((k) => k.startsWith('fx-edit-')), pan);
  const moved = await drew(300, () => T.act('factories-node-move', 's10', '16', '0'));
  t.check('a moved step draws neither the panel nor the left column', !moved.views['fx-edit-side'] && !moved.views['fx-edit-left'], moved);
  await saved();
  await T.settle(700, 8000);
  const words = await drew(3000);
  t.check('"Saved" is not a clock', words.frames === 0, words);
  await back('back to the library');
}

/** A server without what the newer ones can do: the same one behind a front that leaves it out of the handshake. */
async function older() {
  const team = await product('For an older server');
  const GONE = ['factory-branches', 'factory-finish-onward', 'factory-autocompact', 'factory-dry-run'];
  const up = new URL(T.SERVER), asked = [], open_ = new Set();
  const front = createServer((q, a) => {
    asked.push(q.url);
    const u = request({ host: up.hostname, port: up.port, method: q.method, path: q.url, headers: { ...q.headers, host: up.host, ...(q.url.startsWith('/api/handshake') ? { 'accept-encoding': 'identity' } : {}) } }, (r) => {
      if (!q.url.startsWith('/api/handshake')) { a.writeHead(r.statusCode, r.headers); a.flushHeaders(); r.pipe(a); return; }
      let s = ''; r.setEncoding('utf8'); r.on('data', (x) => { s += x; });
      r.on('end', () => { const h = JSON.parse(s); h.server.capabilities = h.server.capabilities.filter((c) => !GONE.includes(c)); const { 'content-length': _, ...head } = r.headers; a.writeHead(r.statusCode, head); a.end(JSON.stringify(h)); });
    });
    u.on('error', () => a.destroy()); a.on('close', () => u.destroy()); q.pipe(u);
  });
  // The live events come over a socket of their own.
  front.on('upgrade', (q, c, head) => {
    const u = connect(Number(up.port), up.hostname, () => { u.write(`${q.method} ${q.url} HTTP/1.1\r\n${q.rawHeaders.reduce((l, x, i) => l + x + (i % 2 ? '\r\n' : ': '), '')}\r\n`); u.write(head); u.pipe(c); c.pipe(u); });
    u.on('error', () => c.destroy()); c.on('error', () => u.destroy()); c.on('close', () => u.destroy());
  });
  front.on('connection', (c) => { open_.add(c); c.on('close', () => open_.delete(c)); });
  await new Promise((r) => front.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${front.address().port}`;
  const port = await new Promise((r) => { const s = listen().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
  const dir = mkdtempSync(join(tmpdir(), 'crundi-v2-config-older-'));
  const env = { ...process.env, CRUNDI_TEST_PORT: String(port), CRUNDI_CONFIG_DIR: dir, CRUNDI_OPEN_URL_FILE: join(dir, 'open-url.txt'), CRUNDI_CEF_CACHE: join(dir, 'cef') };
  delete env.WAYLAND_DISPLAY;
  const app = spawn(process.env.NATIVE_BIN, [], { env, stdio: 'ignore' });
  const was = T;
  let out = false; app.on('exit', () => { out = true; });
  try {
    const d = await t.driver(port, () => !out);
    const ui = (n, ...args) => d.send({ cmd: 'ui', name: n, args: args.map(String) });
    const state = async () => (await d.send({ cmd: 'state' })).state || {};
    T = { ...was, ui, act: ui, state, props: state, until: async (what, test, ms = 20000) => {
      const end = Date.now() + ms; let last;
      while (Date.now() < end) { last = await state(); try { if (test(last)) { t.check(what, true); return last; } } catch { /* not yet */ } await sleep(200); }
      t.check(what, false); console.log('  ' + brief(last)); return last;
    }, snap: async (area, file) => { await sleep(350); mkdirSync(join(process.env.SCREENS_DIR || was.OUT, area), { recursive: true }); return d.send({ cmd: 'snapshot', path: join(process.env.SCREENS_DIR || was.OUT, area, `${file}.png`) }); } };
    await ui('check-server', url);
    await T.until('an older server\'s login step', (s) => s.signinStep === 'Login');
    // (A code is good once: the next one, when the first is still running.)
    await sleep(30000 - (Date.now() % 30000) + 300);
    await ui('sign-in-password', url, was.password, totpNow(was.secret));
    await T.until('signed in there', (s) => s.signedIn && s.online, 30000);
    await ui('select-project', 'demo');
    await ui('tab', 'factories');
    await T.until('its library', (p) => F(p)?.view === 'library' && !F(p).library.loading);
    const e = await open(team, 'a factory with managers opens there');
    t.check('its managers are drawn', e.nodes.filter((n) => n.kind === 'manager').length === 2 && e.canvas.cards === 14, e.nodes);
    await T.act('factories-node-click', 'e', 'lead');
    await T.until('a manager\'s panel', (p) => E(p).pane?.mode === 'person' && E(p).pane.branches.length === 2);
    await T.snap('planning', 'factory-editor-older');
    await fx('e-branch-add');
    await sleep(400);
    t.check('a branch cannot be added there', (await now()).pane.branches.length === 2);
    const c = await T.act('factories-connect', 'lead', 'finish', 'wa');
    t.check('nor a Finish onward', c?.ok === false, c);
    await fx('e-tab', 'dry');
    await T.until('the Dry run\'s panel there', (p) => E(p).tab === 'dry');
    await fx('e-dry-start');
    await sleep(500);
    await T.snap('planning', 'factory-editor-older-dry');
    t.check('the Dry run is not asked for', !(await now()).dry.on && !asked.some((x) => x.startsWith('/api/factories/dry-run')));
    await T.act('factories-node-click', 'e', 'lead');
    await fe('p-name', 'Lead of mobile');
    await saved('what it knows is still edited and saved');
    const f = await kept(team);
    t.check('…and what it does not is kept', f.roster.find((r) => r.id === 'lead').name === 'Lead of mobile' && f.nodes.find((n) => n.id === 'lead').branches.length === 2 && f.roster.find((r) => r.id === 'wa').autocompact === 200000, f.roster);
    d.close();
  } finally {
    T = was;
    if (!out) { const gone = new Promise((r) => app.once('exit', r)); app.kill(); await gone; }
    for (const c of open_) c.destroy();
    front.close();
    rmSync(dir, { recursive: true, force: true });
  }
}
