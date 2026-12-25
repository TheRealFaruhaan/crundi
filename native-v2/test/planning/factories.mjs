import { execSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Factories (run by test/planning.mjs), ported from
// native-gpui/test/planning/factories.mjs. The Factories tab (one screen:
// the start form, the saved factories with their templates, the runs and the
// triggers; Cleanup and a trigger over it), triggers, import and export. A run
// is started for real and stopped: start the test server with
// tools/stub-server.sh (its `claude` is the stand-in, so no real Claude is
// spent). Without it the run's checks are skipped. The editor is
// factory-editor.mjs'; the run's graph, timeline, replay and transcripts
// factory-run.mjs'; the project's Factory panel factory-panel.mjs'.

let T;
const F = (p) => p.planningArea?.factories;
const V = (p) => F(p)?.viewer;
const E = (p) => F(p)?.editor;
const D = (p) => F(p)?.dialogs;
const fx = (...a) => T.act('factories-act', ...a);
const fe = (...a) => T.act('factories-edit', ...a);
// The open confirm or prompt (the widgets' ask layer): the driver's "dialog".
const DLG = (p) => p.dialog || F(p)?.dialog;
// The runs listed before this part started (a part before left them): its own are the others.
let pre = new Set();
const own = (p) => (F(p)?.runs?.items || []).filter((r) => !pre.has(r.id));
const answer = (ok, v = '') => T.ui('dialog-answer', ok ? 'true' : 'false', v);

export async function run(T_, t) {
  T = T_;
  const projDir = `/tmp/crundi-devtest-${new URL(T.SERVER).port}/proj`;
  // ── The Library: no factories of our own yet, the templates ──
  await T.ui('tab', 'factories');
  // From the library, whatever a part before left open (the tab keeps where it was, as the web's).
  if (F(await T.state())?.sub) await fx('sub-back');
  const lib = await T.until('the library loads with the templates', (p) => F(p)?.view === 'library' && !F(p).library.loading && F(p).library.empty && F(p).library.templates.length >= 3);
  // What it holds instead (the failure's line is cut short), and the part ends here.
  if (!lib) { const p = await T.state(); console.log('  factories as it is:', JSON.stringify({ tab: p?.tab, view: F(p || {})?.view, sub: F(p || {})?.sub, library: F(p || {})?.library })?.slice(0, 3000)); return; }
  t.check('the templates name their team', F(lib)?.library.templates.every((x) => x.team.length > 0), F(lib)?.library.templates);
  await sleep(300); await T.snap('planning', 'factories-library-empty');
  // (The pan's or the load's last frames land first: F105/F122.)
  await T.settle(500, 6000);
  const still = T.frames.mark();
  await sleep(1500);
  t.check('the idle library draws no frames', T.frames.since(still).frames === 0, T.frames.since(still));

  // A factory to run, from its template (the editor itself is checked in factory-editor.mjs).
  await fx('use-template', 'tpl_pair');
  await T.until('the template is copied and opens', (p) => F(p)?.sub === 'editor' && E(p)?.state === 'ok' && E(p).nodes.length >= 5, 30000);
  await fx('e-back');
  await T.until('…and it is in the library', (p) => F(p).sub === '' && F(p).library.factories.length === 1);
  // A second one, made new: Export's and Duplicate's refusals at the end use it.
  await fx('new');
  await T.until('New factory asks for a name', (p) => DLG(p)?.fields?.[0]?.value === 'New factory');
  await answer(true, 'Two step');
  await T.until('the skeleton opens', (p) => E(p)?.state === 'ok' && E(p).name === 'Two step' && E(p).nodes.length === 3);
  await fx('e-add', 'employee:');
  await T.until('adding someone new opens the Team', (p) => E(p).nodes.length === 4 && E(p).tab === 'team');
  await fx('e-add-person', 'fullstack');
  await T.until('the new person is on the step', (p) => E(p).nodes.some((n) => n.kind === 'employee' && n.title === 'Developer'));
  await fx('e-back');
  const two = await T.until('Back saves it: both are in the library', (p) => F(p).sub === '' && F(p).library.factories.length === 2);
  await sleep(300); await T.snap('planning', 'factories-library');

  // Runs: none of its own yet.
  await fx('view', 'runs');
  // (Runs a part before left, kanban's trigger run, stay listed: this part counts its own.)
  const listed = await T.until('Runs read', (p) => F(p).view === 'runs' && !F(p).runs.loading);
  pre = new Set((F(listed || {})?.runs?.items || []).map((r) => r.id));

  // ── Start a factory: the change request ──
  writeFileSync(`${projDir}/not-committed.txt`, 'x');
  try { execSync('git init -q -b main && git -c user.email=t@t -c user.name=t commit -q --allow-empty -m init', { cwd: projDir }); } catch { /* already a repo */ }
  const pair = F(two).library.factories.find((f) => f.name !== 'Two step');
  await fx('view', 'library');
  await fx('start-one', pair.id);
  const st = await T.until('the start form: project, factory, the change request, the precheck', (p) => D(p)?.start?.open && !D(p).start.loading && D(p).start.sections.length >= 3
    && D(p).start.branch === 'main' && F(p).pointerModal, 20000);
  t.check('it starts from the factory picked', D(st)?.start.factories[D(st).start.factory] === pair.name, D(st)?.start);
  // Not everything is committed: said, and it starts all the same.
  t.check('uncommitted changes are said before the start', D(st)?.start.goEnabled && D(st).start.info.some((x) => x.kind === 'warn' && /uncommitted changes/.test(x.text)), D(st)?.start);
  // A picture pasted in the change request attaches, named as the web names
  // it (pasted-<time>-<n>.png); its x takes it off again.
  await T.act('factories-clip-image', 'start|title');
  await T.key('v', ['control']);
  await T.until('a pasted picture attaches as pasted-….png', (p) => D(p).start.files.length === 1 && /^pasted-\d+-\d+\.png$/.test(D(p).start.files[0]) && D(p).start.title === '');
  await fx('st-unattach', '0');
  await T.until('its x takes it off', (p) => D(p).start.files.length === 0);
  await fx('st-go');
  await T.until('Start without a title asks for one', (p) => D(p).start.titleBad);
  await fe('start', 'title', 'Add a health check');
  for (const s of D(st).start.sections) await fe('start', 'sec:' + s.id, s.id === 'done' ? 'GET /health answers 200' : 'Something about ' + s.label);
  await sleep(300); await T.snap('planning', 'factories-start');
  await fx('st-go');
  // "/health" in the text reads as a skill the project does not have: said, with Start anyway.
  await T.until('a missing skill is named, with Start anyway', (p) => D(p).start.info.some((x) => /names skill the project does not have: \/health/.test(x.text)) && D(p).start.info.some((x) => x.kind === 'anyway'), 20000);
  await fx('st-go', 'anyway');
  const started = await T.until('the run starts and its live graph opens', (p) => !D(p).start.open && F(p).sub === 'viewer' && V(p)?.came && V(p).nodes?.length >= 5, 40000);
  if (!started) { const p = await T.props(); console.log('start form:', JSON.stringify(D(p)?.start), 'sub:', F(p)?.sub, 'viewer:', JSON.stringify(V(p))?.slice(0, 400), 'toast:', JSON.stringify(p.toast)); t.check('(the run could not start: is the server started with tools/stub-server.sh?)', false); return; }
  // The graph, a step's pane, the timeline, the replay slider and the transcripts: factory-run.mjs and factory-panel.mjs.
  const rid = V(started).id;

  // The list while the run goes on: the project's form says so and opens it.
  await fx('sub-back');
  const on = await T.until('one at a time: the form names the run that is going, with Open it', (p) => F(p).sub === '' && D(p).column.goEnabled === false && D(p).column.info.some((x) => /already running here/.test(x.text)) && D(p).column.info.some((x) => x.kind === 'open' && x.id === rid), 20000);
  t.check('…and Recent runs has it, by its own line', on && own(on).length === 1 && own(on)[0].line.length > 0 && /^Today \d\d:\d\d/.test(own(on)[0].meta), F(on || {})?.runs);
  await sleep(300); await T.snap('planning', 'factories-list-live');
  // (The run's start is a new message: its line in the project name's place ends on its own 3.5 s later.)
  await T.until('…the top bar\'s flash of the run\'s message has ended', (p) => !p.nameFlash, 8000);
  await T.settle(500, 6000);
  await heldStill(t, 'the list, while a run goes on');
  await fx('st-open-active', rid);
  await T.until('Open it shows the run', (p) => F(p).sub === 'viewer' && V(p)?.id === rid);

  // Stop it: asked first (the project's Factory panel is factory-panel.mjs').
  await T.ui('planning:factories-run', 'stop');
  await T.until('Stop asks first', (p) => /Stop this factory/.test(`${DLG(p)?.title || ''} ${DLG(p)?.message || ''}`));
  await answer(true);

  // A trigger, from the tab: when a card enters To do.
  await fx('sub-back');
  await T.until('the library', (p) => F(p).sub === '');
  await fx('trigger', '');
  const tr = await T.until('New trigger: kanban, To do, the card\'s title as the CR\'s', (p) => D(p).trigger.open && !D(p).trigger.loading && D(p).trigger.title === 'New trigger' && D(p).trigger.crTitle === '{{card.title}}'
    && D(p).trigger.sections.some((s) => s.id === 'goal' && s.value === '{{card.description}}'), 20000);
  t.check('a new trigger waits its turn', D(tr)?.trigger.busy === 1, D(tr)?.trigger);
  await fe('trig', 'name', 'Cards to the team');
  await sleep(300); await T.snap('planning', 'factories-trigger');
  await fx('tr-save');
  await T.until('saved, the form closes', (p) => !D(p).trigger.open, 20000);

  // Runs lists the stopped run; Cleanup its worktree.
  await fx('view', 'runs');
  await T.until('Runs lists the run, stopped', (p) => own(p).length === 1 && own(p)[0].chip === 'Stopped' && /^Today \d\d:\d\d · \d/.test(own(p)[0].meta));
  await theTriggers(t, pair);
  await fx('view', 'cleanup');
  const cl = await T.until('Cleanup lists the stopped run\'s worktree', (p) => F(p).view === 'cleanup' && !F(p).cleanup.loading && F(p).cleanup.items.length >= 1, 20000);
  t.check('it says what it is', /Worktree of a stopped run|Kept branch/.test(F(cl)?.cleanup.items[0].title || ''), F(cl)?.cleanup);
  await sleep(300); await T.snap('planning', 'factories-cleanup');
  await fx('cleanup-delete');
  await T.until('Delete selected without a pick says so', (p) => /Choose what to delete first/.test(JSON.stringify(p.toast || '')));
  // What is picked, and what would be lost with it, is asked first.
  const left = F(cl).cleanup.items.length, gone = F(cl).cleanup.items[0].id;
  await fe('cleanup', 'pick:' + gone, '1');
  await T.until('one is picked', (p) => F(p).cleanup.items.some((x) => x.id === gone && x.picked));
  await fx('cleanup-delete');
  const lose = await T.until('it asks, and says what is lost', (p) => /^Delete/.test(DLG(p)?.title || '') && DLG(p).danger && DLG(p).intro.length > 10);
  await sleep(300); await T.snap('planning', 'factories-cleanup-ask');
  await answer(true);
  await T.until('deleted: it is off the list', (p) => !DLG(p) && !F(p).cleanup.loading && F(p).cleanup.items.length === left - 1 && !F(p).cleanup.items.some((x) => x.id === gone), 20000);
  if (!lose) console.log('dialog:', JSON.stringify(DLG(await T.props())));
  await T.key('Escape');
  await T.until('Escape closes Cleanup; the list is under it', (p) => !F(p).cleanup.open && F(p).view === 'library');
  // A factory deleted elsewhere while open: Export and Duplicate refused (the refused save itself and Back's question
  // are factory-editor.mjs' checks; here they are only waited for).
  await fx('view', 'library');
  const tw = F(await T.until('the library again', (p) => F(p).view === 'library' && F(p).library.factories.length === 2)).library.factories.find((f) => f.name === 'Two step');
  await fx('edit', tw.id);
  const twe = await T.until('Two step opens in the editor', (p) => F(p).sub === 'editor' && E(p)?.state === 'ok' && E(p).name === 'Two step');
  await T.api.http('POST', '/api/factories', { action: 'delete', id: tw.id });
  await T.act('factories-node-click', 'e', E(twe).nodes.find((n) => n.kind === 'employee').id);
  await fe('ed', 'label', 'Gone elsewhere');
  await quietly((p) => E(p).saveLabel === 'Not saved', 10000);
  // Export and Duplicate save first: refused, they say so, and why.
  await fx('export', tw.id);
  await T.until('Export says Not exported, with the reason', (p) => /Not exported: .*Factory not found/.test(JSON.stringify(p.toast || '')), 8000);
  await fx('copy', tw.id);
  await T.until('Duplicate says Not copied, with the reason', (p) => /Not copied: .*Factory not found/.test(JSON.stringify(p.toast || '')), 8000);
  // Back to the library, leaving the edit (factory-editor.mjs checks the question).
  await fx('e-back');
  await quietly((p) => !!DLG(p), 8000);
  await answer(true);
  await T.until('the library, without the factory deleted elsewhere', (p) => F(p).sub === '' && F(p).view === 'library' && F(p).library.factories.length === 1);
}

/** Waits for `test` without counting it as a check (another suite checks it). */
async function quietly(test, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { if (test(await T.props())) return; } catch { /* not yet */ } await sleep(120); }
}

/** Nothing is drawn, and no view's count moves, for three seconds. */
async function heldStill(t, what) {
  const m = T.frames.mark(), was = (await T.props()).renders;
  await sleep(3000);
  const f = T.frames.since(m), is = (await T.props()).renders;
  const moved = Object.keys(is).filter((k) => is[k] !== was[k]);
  t.check(`${what}: still for 3 s, no view drawn again`, moved.length === 0, { moved, frames: f });
}

/** The saved factories, their runs and their triggers, on the one screen. */
async function theTriggers(t, pair) {
  await fx('view', 'library');
  const row = (p, name) => F(p).triggers.items.find((x) => x.name === name);
  await T.until('the trigger made in the tab is in its list', (p) => row(p, 'Cards to the team')?.on && /when a card enters To do/.test(row(p, 'Cards to the team').sub));

  // At a time of day.
  await fx('trigger', '');
  await T.until('a new trigger', (p) => D(p).trigger.open && !D(p).trigger.loading && D(p).trigger.title === 'New trigger');
  await fe('trig', 'kind', '1');
  await fe('trig', 'name', 'Monday mornings');
  await fe('trig', 'at', '07:30');
  await fe('trig', 'day', '1');
  // A title has to come out filled in: refused, the form keeps what was typed.
  await fx('tr-save');
  await T.until('without a title it is not saved, says why, and keeps what was typed', (p) => D(p).trigger.open && /title/i.test(JSON.stringify(p.toast || '')) && D(p).trigger.name === 'Monday mornings' && D(p).trigger.at === '07:30', 8000);
  await fe('trig', 'title', 'Prices of {{date}}');
  await fx('tr-save');
  await T.until('at a time: saved, its row says when', (p) => !D(p).trigger.open && /at 07:30 on Mon/.test(row(p, 'Monday mornings')?.sub || ''), 15000);

  // By a webhook, signed.
  await fx('trigger', '');
  await T.until('one more', (p) => D(p).trigger.open && !D(p).trigger.loading);
  await fe('trig', 'kind', '2');
  await fe('trig', 'name', 'An alert');
  await fe('trig', 'title', 'Look at {{payload.message}}');
  await fe('trig', 'sample', '{"message": "CPU above 90%"}');
  await fx('tr-preview');
  await T.until('Preview fills it in from the sample', (p) => D(p).trigger.preview.some((l) => l.includes('Look at CPU above 90%')), 8000);
  await fe('trig', 'sample', '{"message": ');
  await fx('tr-preview');
  await T.until('…and says when it is not JSON', (p) => /^That is not valid JSON/.test(D(p).trigger.preview[0] || ''));
  await fx('tr-save');
  const hk = await T.until('saved: it stays, with its address', (p) => D(p).trigger.open && D(p).trigger.editing && D(p).trigger.hook && /\/api\/factory-hook\/trigger\/trg_/.test(D(p).trigger.hookUrl), 15000);
  const list = await T.api.http('GET', '/api/factory-triggers');
  const key = list.body.triggers.find((x) => x.name === 'An alert').webhook.key;
  t.check('the driver never tells its key', !!key && !JSON.stringify(await T.props()).includes(key), D(hk)?.trigger.hookUrl);
  await sleep(300); await T.snap('planning', 'factories-trigger-webhook');
  await fx('tr-rotate', 'key');
  await T.until('a new key is asked for first', (p) => /key/i.test(DLG(p)?.title || ''));
  await answer(true);
  await T.until('…and made', (p) => !DLG(p) && D(p).trigger.open, 8000);
  const now = (await T.api.http('GET', '/api/factory-triggers')).body.triggers.find((x) => x.name === 'An alert').webhook.key;
  t.check('the key is another one', !!now && now !== key);
  await T.key('Escape');
  await T.until('Escape closes it; nothing was changed, nothing asked', (p) => !D(p).trigger.open && !DLG(p) && !!row(p, 'An alert'));

  // Run now: what it did is kept with it.
  await fx('list-trigger', F(await T.props()).triggers.items.find((x) => x.name === 'Monday mornings').id);
  await T.until('the time\'s trigger again', (p) => D(p).trigger.open && !D(p).trigger.loading && D(p).trigger.at === '07:30' && D(p).trigger.days.join() === '1' && D(p).trigger.crTitle === 'Prices of {{date}}');
  await fx('tr-run');
  const ran = await T.until('Run now starts one, by its own row', (p) => own(p).length === 2 && own(p)[0].task.startsWith('Prices of '), 30000);
  await T.until('…and What it did has it', (p) => D(p).trigger.open && D(p).trigger.history >= 1, 10000);
  await T.key('Escape');
  await T.until('…and Escape closes it', (p) => !D(p).trigger.open && !DLG(p));
  await T.api.http('POST', '/api/factory-runs', { action: 'stop', id: own(ran || {})[0]?.id });
  await T.until('stopped from elsewhere: its row follows', (p) => own(p)[0]?.chip === 'Stopped', 20000);

  // Export: the open editor's words are in the file.
  const out = `/tmp/crundi-export-${process.pid}.json`;
  await fx('edit', pair.id);
  await T.until('the editor', (p) => F(p).sub === 'editor' && E(p)?.state === 'ok' && E(p).id === pair.id);
  await fe('ed', 'description', 'Words not saved yet');
  await fx('view', 'library');
  await T.ui('pick-next', out);
  await fx('export', pair.id);
  await T.until('exported', (p) => existsSync(out) && /Saved /.test(JSON.stringify(p.toast || '')), 15000);
  t.check('what was typed last is in the file', existsSync(out) && readFileSync(out, 'utf8').includes('Words not saved yet'));
  // Import brings it in as another one, whose trigger loses it when it is deleted.
  await fx('e-back');
  await T.until('the list again', (p) => F(p).sub === '');
  const had = F(await T.props()).library.factories.map((f) => f.id);
  await T.ui('pick-next', out);
  await fx('import');
  const im = await T.until('imported as another factory', (p) => F(p).library.factories.length === had.length + 1, 15000);
  rmSync(out, { force: true });
  const copy = F(im)?.library.factories.find((f) => !had.includes(f.id));
  const made = await T.api.http('POST', '/api/factory-triggers', { action: 'save', trigger: { name: 'Left behind', enabled: true, project: 'demo', factoryId: copy?.id, kind: 'schedule', schedule: { at: '09:00', days: [] }, cr: { title: 'A title' }, ifBusy: 'queue' } });
  await fx('delete', copy?.id);
  await T.until('Delete asks', (p) => /^Delete "/.test(DLG(p)?.title || ''));
  await answer(true);
  await T.until('it is gone', (p) => !DLG(p) && F(p).library.factories.length === had.length, 10000);
  await fx('retry');
  await T.until('its trigger stays in the list, with no factory\'s name', (p) => /^At 09:00/.test(row(p, 'Left behind')?.sub || ''), 10000);
  await fx('list-trigger', made.body?.trigger?.id || F(await T.props()).triggers.items.find((x) => x.name === 'Left behind')?.id);
  await T.until('its form says No longer there', (p) => D(p).trigger.open && D(p).trigger.lost);
  await fx('tr-save');
  await T.until('Save asks for another factory, and never takes one by itself', (p) => D(p).trigger.wrong && D(p).trigger.factoryId === copy?.id);
  await sleep(300); await T.snap('planning', 'factories-trigger-lost');
  await fx('tr-delete');
  await T.until('Delete asks', (p) => !!DLG(p));
  await answer(true);
  await T.until('deleted', (p) => !D(p).trigger.open && !row(p, 'Left behind'), 10000);

  // Still, with all of it on show.
  await T.settle(500, 6000);
  await heldStill(t, 'the list');
}
