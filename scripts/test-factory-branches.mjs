#!/usr/bin/env node
/**
 * test-factory-branches.mjs — managers, departments and branches
 * (docs/factory-branches.md) in the model, the validator and the engine.
 * Pure: no runner, no disk, so it takes a blink.
 *
 * The model: the role and department on a person, a manager's node and its
 * branches kept by normalize (and nothing added to a factory without them).
 * The validator: the example is valid; branches close back where they start;
 * a manager's Finish goes to its own manager; an employee in two branches is
 * refused with the reason; the role cannot go while its node has branches;
 * the two warnings; loops inside a branch still need a limit; a factory from
 * before branches is judged exactly as before.
 * The engine: the design's example run, step by step (Backend returns first,
 * the Mobile lead wakes at once and sends it out again while UI still works,
 * a return arriving while the manager is mid-turn waits its turn, Finish
 * refused while a branch is out or a return unread, the lead's Finish wakes
 * the Director, the Director's Finish ends the run), escalation to the
 * nearest manager, and a manager's own escalation taking its work back.
 *
 * Run: node scripts/test-factory-branches.mjs
 */

import * as E from '../src/factory-engine.js';
import { normalizeFactory, validateFactory, branchTree, departmentOf, managerNodeOf, outputsOf, shownName, shownLabel, shownPersona, DEFAULT_MANAGER_PERSONA } from '../src/factory-model.js';
import { standard, branched, finishOnward } from './factory-fixtures.mjs';
import { voldCases } from './factory-vold-cases.mjs';
import { factoryTemplates } from '../src/factory-templates.js';
import { readFileSync } from 'node:fs';
import { systemPromptFor, stepMessage } from '../src/factory-prompts.js';
import { TOOLS } from '../src/mcp-tools.js';
import { layoutFactory } from '../src/factory-model.js';

let failed = 0;
const ok = (c, l) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l); if (!c) failed++; };
const has = (r, code) => r.errors.some(e => e.code === code);
const warns = (r, code) => r.warnings.some(e => e.code === code);
const edit = (fn) => { const f = branched(); fn(f); return validateFactory(f); };
const acts = (res) => res.effects.filter(e => e.type === 'activate');
const who = (res) => acts(res).map(a => a.employeeId).sort().join(',');
const tokenOf = (run, id) => E.tokensFor(run, id)[0];
function step(run, id, payload, meta) {
  const t = tokenOf(run, id);
  if (!t) throw new Error(`nobody waiting for ${id}: ${JSON.stringify(run.tokens)}`);
  const res = E.handoff(run, t.id, payload, meta);
  if (!res.ok) throw new Error(`${id}: ${res.error}`);
  return res;
}
const refuse = (run, id, payload) => E.handoff(run, tokenOf(run, id).id, payload);

// ─── Model ───
{
  const f = normalizeFactory(branched());
  const lead = f.roster.find(r => r.id === 'lead');
  ok(lead.role === 'manager' && lead.department === 'Mobile', 'model: a manager keeps its role and its department');
  ok(!('role' in f.roster.find(r => r.id === 'api')) && !('role' in f.roster.find(r => r.id === 'manager')), 'model: nobody else gains a role field');
  const node = f.nodes.find(n => n.id === 'lead');
  ok(node.type === 'manager' && node.employeeId === 'lead' && node.branches.length === 2, 'model: a manager node keeps its person and its branches');
  ok(outputsOf(node).join() === 'backend,ui,finish' && outputsOf(f.nodes.find(n => n.id === 'dir')).join() === 'mobile,web,finish', 'model: each branch is an output of its node');
  const old = normalizeFactory(standard());
  ok(old.nodes.every(n => !('branches' in n)) && old.roster.every(r => !('role' in r) && !('department' in r)) && outputsOf(old.nodes.find(n => n.id === 'mgr')).join() === 'out,finish',
    'model: a factory from before branches gains no field and keeps its one "out"');
  const junk = normalizeFactory({ nodes: [{ id: 'm', type: 'manager', branches: [{ id: 'finish', name: 'A' }, { id: 'x', name: 'B' }, { id: 'x', name: 'C' }, 'no'] }] });
  const ids = junk.nodes[0].branches.map(b => b.id);
  ok(ids.length === 3 && !ids.includes('finish') && new Set(ids).size === 3, 'model: branch ids are never a reserved output and never repeat');
  const t = branchTree(f);
  ok(t.uses && t.director === 'dir' && t.managers.get('lead').parent === 'dir' && t.managers.get('lead').parentBranch === 'mobile', 'tree: the Mobile lead sits in the Director\'s Mobile branch');
  ok(t.nodeBranch.get('api').home === 'lead' && t.nodeBranch.get('api').id === 'backend' && t.nodeBranch.get('uir').id === 'ui' && t.nodeBranch.get('wr').home === 'dir', 'tree: every step knows its branch');
  ok([...departmentOf(f, t, 'lead')].sort().join() === 'api,data,sync,uia,uir' && departmentOf(f, t, 'dir').has('api') && departmentOf(f, t, 'dir').has('lead') && departmentOf(f, t, 'dir').has('wr'),
    'tree: a department holds its branches\' people, nested departments included');
  ok(managerNodeOf(f, t, 'api') === 'lead' && managerNodeOf(f, t, 'lead') === 'dir' && managerNodeOf(f, t, 'wa') === 'dir' && managerNodeOf(f, t, 'manager') === '', 'tree: everyone\'s nearest manager');
  ok(!branchTree(old).uses, 'tree: a factory from before branches uses none');
}

// ─── Validator ───
{
  const r = validateFactory(branched());
  ok(r.ok && !r.warnings.length, 'valid: the example has no errors and no warnings' + (r.ok ? '' : ' ' + JSON.stringify(r.errors)));
  ok(validateFactory(standard()).ok, 'valid: a factory from before branches is still valid');
  const before = validateFactory(standard());
  ok(before.errors.length === 0 && before.warnings.every(w => !/branch|manager-/.test(w.code)), 'valid: and gains no branch warnings');

  let v = edit(f => { f.edges.find(e => e.id === 'eUiBack').target = 'dir'; });
  ok(has(v, 'branch-escapes'), 'refused: a branch that ends at another manager\'s node');
  v = edit(f => { f.edges = f.edges.filter(e => e.id !== 'eUiBack'); });
  ok(has(v, 'output-unwired') || has(v, 'branch-open'), 'refused: a branch that never comes back');
  v = edit(f => { f.edges = f.edges.filter(e => e.id !== 'eWeb'); });
  ok(has(v, 'output-unwired') && v.errors.some(e => /branch "Web"/.test(e.message)), 'refused: a branch that leads nowhere, named');
  v = edit(f => { f.edges.find(e => e.id === 'eLeadFin').target = 'end'; });
  ok(has(v, 'finish-not-parent'), 'refused: a manager\'s Finish going to Result (only the Director\'s does)');
  v = edit(f => { f.edges.find(e => e.id === 'eFin').target = 'lead'; });
  ok(has(v, 'finish-not-end'), 'refused: the Director\'s Finish not going to Result');
  v = edit(f => { f.nodes.find(n => n.id === 'wr').employeeId = 'uir'; f.roster = f.roster.filter(x => x.id !== 'wr'); });
  ok(has(v, 'employee-two-branches') && v.errors.some(e => e.code === 'employee-two-branches' && /UI reviewer/.test(e.message) && /"UI"/.test(e.message) && /"Web"/.test(e.message) && /one branch only/.test(e.message)),
    'refused: an employee in two branches, naming the person and both branches');
  v = edit(f => { f.nodes.find(n => n.id === 'data').employeeId = 'api'; f.roster = f.roster.filter(x => x.id !== 'data'); });
  ok(!has(v, 'employee-two-branches'), 'allowed: one person on two steps of the same branch');
  v = edit(f => { f.edges.push({ id: 'x1', source: 'uia', target: 'wa' }); });
  ok(v.errors.length > 0, 'refused: a step wired from one branch into another');
  v = edit(f => { delete f.roster.find(x => x.id === 'lead').role; });
  ok(has(v, 'manager-role-off') && v.errors.some(e => /has branches/.test(e.message)), 'refused: the manager role switched off while its node has branches');
  v = edit(f => { f.roster.find(x => x.id === 'api').role = 'manager'; });
  ok(has(v, 'manager-on-step'), 'refused: a manager placed on an ordinary step');
  v = edit(f => { f.roster.find(x => x.id === 'lead').memory = 'fresh'; });
  ok(v.ok && warns(v, 'manager-fresh-memory'), 'warning: a manager with Memory "fresh"');
  v = edit(f => {
    const n = f.nodes.find(x => x.id === 'lead'); delete n.branches;
    f.edges = f.edges.filter(e => !['eBackend', 'eUi', 'eApi', 'eData', 'eSync', 'eNone', 'eApiJ', 'eDataJ', 'eSyncJ', 'eBackendBack', 'eUiRev', 'eUiBack'].includes(e.id));
    f.nodes = f.nodes.filter(x => !['dParts', 'api', 'data', 'sync', 'jParts', 'uia', 'uir'].includes(x.id));
    f.roster = f.roster.filter(x => !['api', 'data', 'sync', 'uia', 'uir'].includes(x.id));
  });
  ok(v.ok && warns(v, 'manager-no-branches'), 'warning: a manager with no branches' + (v.ok ? '' : ' ' + JSON.stringify(v.errors)));
  v = edit(f => { f.edges.find(e => e.id === 'eWebNo').maxRounds = 0; });
  ok(has(v, 'loop-no-limit'), 'refused: a loop inside a branch without a round limit');
  v = edit(f => { f.nodes.push({ id: 'dir2', type: 'manager', label: 'Another' }); });
  ok(has(v, 'manager-many'), 'refused: two Directors');
  v = edit(f => { f.edges.push({ id: 'n1', kind: 'note', source: 'lead', target: 'api' }, { id: 'n2', kind: 'note', source: 'dir', target: 'api' }); });
  ok(v.ok, 'allowed: a manager\'s note to its own department, and the Director\'s to anyone');
  v = edit(f => { f.edges.push({ id: 'n1', kind: 'note', source: 'lead', target: 'wa' }); });
  ok(has(v, 'note-outside-department'), 'refused: a manager\'s note to someone outside its department');
  v = edit(f => { f.nodes.find(n => n.id === 'dOk').decision.answeredBy = 'uir'; });
  ok(has(v, 'employee-two-branches'), 'refused: a decision in one branch answered by someone who works in another');
  v = edit(f => { f.nodes.find(n => n.id === 'dParts').decision.answeredBy = 'lead'; f.nodes.find(n => n.id === 'dOk').decision.answeredBy = 'manager'; });
  ok(v.ok, 'allowed: a decision answered by its branch\'s manager, or by the Director');
  v = edit(f => { f.nodes.find(n => n.id === 'dir').branches[0].name = ''; });
  ok(has(v, 'branch-unnamed'), 'refused: a branch without a name');
}

// ─── Engine: the example run ───
let res = E.start(E.createRun({ id: 'r1', project: 'p', factory: branched(), task: 'Ship it' }));
ok(res.ok && who(res) === 'manager', 'run: the Director gets the task');
let run = res.run;
{
  const req = E.requirements(run, tokenOf(run, 'manager').id);
  ok(req.canFinish && req.branches.list.map(b => b.id).join() === 'mobile,web' && req.branches.list.every(b => !b.out && b.round === 0) && req.route === null, 'requirements: the Director sees its two branches, none out');
  ok(req.branches.list[0].to === 'Mobile lead' && req.branches.list[1].to === 'Web agent', 'requirements: and where each starts');
  let bad = refuse(run, 'manager', { summary: 'waiting' });
  ok(!bad.ok && /None of your branches is out/.test(bad.error) && /"Mobile", "Web"/.test(bad.error), 'refused: waiting when nothing is out, with the branches named');
  bad = refuse(run, 'manager', { summary: 'go', send: ['ios'] });
  ok(!bad.ok && /not one of your branches/.test(bad.error), 'refused: an unknown branch');
  bad = refuse(run, 'manager', { summary: 'go', send: ['mobile', 'Mobile'] });
  ok(!bad.ok && /twice/.test(bad.error), 'refused: a branch named twice');
  bad = refuse(run, 'manager', { summary: 'go', send: ['mobile'], finish: true });
  ok(!bad.ok && /not both/.test(bad.error), 'refused: finish and send together');
}
res = step(run, 'manager', { summary: 'Two tracks', send: [{ branch: 'mobile', message: 'Build the app' }, { branch: 'Web', message: 'Build the site' }] });
run = res.run;
ok(res.effects.filter(e => e.type === 'workspace').length === 2 && new Set(run.tokens.filter(t => t.branch).map(t => t.ws)).size === 2 && run.tokens.filter(t => t.branch).every(t => t.ws !== 'main'),
  'run: each branch works in its own workspace, cut from its manager\'s');
ok(who(res) === 'lead,wa' && acts(res).find(a => a.employeeId === 'lead').context.message === 'Build the app' && acts(res).find(a => a.employeeId === 'wa').context.message === 'Build the site',
  'run: both branches go out at once, each with its own message');
ok(run.tokens.find(t => t.nodeId === 'dir').status === 'idle' && !tokenOf(run, 'manager') && run.status === 'running', 'run: the Director waits, the run goes on');
{
  const seats = E.branchesIn(run);
  ok(seats.length === 2 && seats.find(s => s.rosterId === 'manager').list.every(b => b.out && b.round === 1), 'run: both of the Director\'s branches are out, round 1');
}
// The Mobile lead: Backend (API and Data) and UI, at once.
res = step(run, 'lead', { summary: 'Split', send: [{ branch: 'backend', message: 'API and data first' }, { branch: 'ui', message: 'Screens' }], answers: { dParts: ['api', 'data'] } });
run = res.run;
ok(who(res) === 'api,data,uia', 'run: the Mobile lead sends Backend (fanned out to API and Data) and UI at once');
ok(run.tokens.find(t => t.nodeId === 'lead').status === 'idle', 'run: the Mobile lead waits');
{
  const seat = run.tokens.find(t => t.nodeId === 'lead').id;
  let bad = E.handoff(run, seat, { summary: 'x', finish: true });
  ok(!bad.ok && /cannot finish while a branch is out/.test(bad.error), 'refused: a waiting manager cannot finish');
  bad = E.handoff(run, seat, { summary: 'x' });
  ok(!bad.ok && /already waiting/.test(bad.error), 'refused: a waiting manager handing off with nothing to send');
  // The Director is waiting too; on the person's word it may still start a branch that is not out.
  let r2 = E.start(E.createRun({ id: 'r1b', project: 'p', factory: branched(), task: 't' })).run;
  r2 = step(r2, 'manager', { summary: 'mobile first', send: ['mobile'] }).run;
  const dseat = r2.tokens.find(t => t.nodeId === 'dir');
  const more = E.handoff(r2, dseat.id, { summary: 'web too', send: [{ branch: 'web', message: 'Start now' }] });
  ok(dseat.status === 'idle' && more.ok && who(more) === 'wa' && more.run.tokens.find(t => t.nodeId === 'dir').status === 'idle', 'run: a waiting manager may send another branch out meanwhile, and goes on waiting');
}
// Backend comes back first.
res = step(run, 'api', { summary: 'API done' }); run = res.run;
ok(acts(res).length === 0, 'run: API waits at the Join for Data');
res = step(run, 'data', { summary: 'Data done' }); run = res.run;
ok(who(res) === 'lead' && acts(res)[0].context.returned.branch === 'backend' && acts(res)[0].context.returned.round === 1 && /API done/.test(acts(res)[0].context.summary) && /Data done/.test(acts(res)[0].context.summary),
  'run: Backend returns and the Mobile lead is woken at once, with what came back');
ok(tokenOf(run, 'uia') && tokenOf(run, 'wa'), 'run: UI and Web keep working meanwhile');
{
  const leadWs = run.tokens.find(t => t.nodeId === 'lead').ws;
  const merges = res.effects.filter(e => e.type === 'merge');
  const back = merges[merges.length - 1];
  ok(back && back.into === leadWs && back.abort === true && back.contTokenId === run.tokens.find(t => t.nodeId === 'lead').id && res.effects.indexOf(back) < res.effects.findIndex(e => e.type === 'activate'),
    'run: its work is merged into the manager\'s workspace before the manager is told (a conflict becomes a notice, not a stop)');
}
{
  const req = E.requirements(run, tokenOf(run, 'lead').id);
  const b = Object.fromEntries(req.branches.list.map(x => [x.id, x]));
  ok(!b.backend.out && b.backend.round === 1 && b.ui.out && b.ui.round === 1, 'requirements: the lead sees Backend back and UI still out');
  let bad = refuse(run, 'lead', { summary: 'done', finish: true });
  ok(!bad.ok && /cannot finish while a branch is out: "UI"/.test(bad.error), 'refused: Finish while a branch is out, naming it');
  bad = refuse(run, 'lead', { summary: 'again', send: ['ui'] });
  ok(!bad.ok && /still out/.test(bad.error), 'refused: sending out a branch that is still out');
}
// UI moves on while the lead is mid-turn: its return must wait for the lead's handoff.
res = step(run, 'uia', { summary: 'Screens built' }); run = res.run;
ok(who(res) === 'uir', 'run: UI goes on to its reviewer');
res = step(run, 'uir', { summary: 'Screens fine' }); run = res.run;
ok(acts(res).length === 0 && run.returns.lead.length === 1 && run.returns.lead[0].branch === 'ui', 'run: UI returns while the lead is mid-turn: queued, nobody woken twice');
{
  const bad = refuse(run, 'lead', { summary: 'done', finish: true });
  ok(!bad.ok && /have not read/.test(bad.error) && /"UI"/.test(bad.error), 'refused: Finish while a return is unread');
}
// The lead sends Backend a second round (Sync this time); it is then given UI's return.
res = step(run, 'lead', { summary: 'Backend again', send: [{ branch: 'backend', message: 'Now sync' }], answers: { dParts: ['sync'] } }); run = res.run;
ok(who(res) === 'lead,sync' && acts(res).find(a => a.employeeId === 'sync').context.message === 'Now sync', 'run: Backend goes out for round 2');
ok(acts(res).find(a => a.employeeId === 'lead').context.returned.branch === 'ui' && !run.returns, 'run: and the lead is given UI\'s return next, once');
ok(E.requirements(run, tokenOf(run, 'lead').id).branches.list.find(b => b.id === 'backend').round === 2, 'run: Backend is on round 2');
res = step(run, 'lead', { summary: 'UI noted, waiting for backend' }); run = res.run;
ok(acts(res).length === 0 && run.tokens.find(t => t.nodeId === 'lead').status === 'idle', 'run: the lead hands off with nothing to send and waits');
res = step(run, 'sync', { summary: 'Sync done' }); run = res.run;
ok(who(res) === 'lead' && acts(res)[0].context.returned.round === 2, 'run: Backend round 2 returns and wakes the lead');
// The lead finishes: the Director is woken with Mobile's return.
res = step(run, 'lead', { summary: 'Mobile is done', finish: true }); run = res.run;
ok(who(res) === 'manager' && acts(res)[0].context.returned.branch === 'mobile' && acts(res)[0].context.summary === 'Mobile is done' && acts(res)[0].context.from.name === 'Mobile lead',
  'run: the Mobile lead\'s Finish wakes the Director with Mobile\'s return');
ok(run.status === 'running' && !run.tokens.some(t => t.nodeId === 'lead'), 'run: a manager\'s Finish does not end the run');
{
  const bad = refuse(run, 'manager', { summary: 'all done', finish: true });
  ok(!bad.ok && /"Web"/.test(bad.error), 'refused: the Director finishing while Web is out');
}
res = step(run, 'manager', { summary: 'Waiting for web' }); run = res.run;
// Web: one round of changes inside the branch, then approved.
res = step(run, 'wa', { summary: 'Site built' }); run = res.run;
res = step(run, 'wr', { summary: 'Not yet', answers: { dOk: 'no' } }); run = res.run;
ok(who(res) === 'wa', 'run: a loop inside a branch goes round without waking anyone above');
res = step(run, 'wa', { summary: 'Fixed' }); run = res.run;
res = step(run, 'wr', { summary: 'Good', answers: { dOk: 'yes' } }); run = res.run;
ok(who(res) === 'manager' && acts(res)[0].context.returned.branch === 'web', 'run: Web returns to the Director');
res = step(run, 'manager', { summary: 'Shipped', finish: true }); run = res.run;
ok(res.effects.some(e => e.type === 'finish') && run.status === 'finishing' && run.outcome.summary === 'Shipped', 'run: the Director\'s Finish ends the run');
ok(run.tokens.length === 1 && run.tokens[0].status === 'finished', 'run: nothing is left out');

// ─── Rounds: any number, and each round starts the branch's loops afresh ───
{
  let r = E.start(E.createRun({ id: 'r2', project: 'p', factory: branched(), task: 't' })).run;
  r = step(r, 'manager', { summary: 'go', send: ['web'] }).run;
  for (let round = 1; round <= 4; round++) {
    r = step(r, 'wa', { summary: 'a' }).run;
    r = step(r, 'wr', { summary: 'no', answers: { dOk: 'no' } }).run;
    r = step(r, 'wa', { summary: 'b' }).run;
    r = step(r, 'wr', { summary: 'no', answers: { dOk: 'no' } }).run;
    ok((r.edgeCounts.eWebNo || 0) === 2, `rounds: round ${round} used its two inner rounds`);
    r = step(r, 'wa', { summary: 'c' }).run;
    const back = step(r, 'wr', { summary: 'yes', answers: { dOk: 'yes' } });
    r = back.run;
    if (round < 4) r = step(r, 'manager', { summary: 'again', send: ['web'] }).run;
  }
  ok(r.branchRounds['dir|web'] === 4 && tokenOf(r, 'manager'), 'rounds: a branch goes out as many times as its manager says');
  // The inner loop's limit still holds inside one round: the third "no" escalates to the nearest manager.
  r = step(r, 'manager', { summary: 'again', send: ['web'] }).run;
  r = step(r, 'wa', { summary: 'a' }).run;
  r = step(r, 'wr', { summary: 'no', answers: { dOk: 'no' } }).run;
  r = step(r, 'wa', { summary: 'b' }).run;
  r = step(r, 'wr', { summary: 'no', answers: { dOk: 'no' } }).run;
  r = step(r, 'wa', { summary: 'c' }).run;
  const lim = step(r, 'wr', { summary: 'no', answers: { dOk: 'no' } });
  ok(who(lim) === 'manager' && /reached its limit/.test(acts(lim)[0].context.escalation) && acts(lim)[0].context.returned.branch === 'web', 'rounds: a used-up loop inside a branch escalates to its own manager');
}

// ─── Escalation: to the nearest manager, then up ───
{
  let r = E.start(E.createRun({ id: 'r3', project: 'p', factory: branched(), task: 't' })).run;
  r = step(r, 'manager', { summary: 'go', send: ['mobile', 'web'] }).run;
  r = step(r, 'lead', { summary: 'go', send: ['backend', 'ui'], answers: { dParts: ['api', 'data', 'sync'] } }).run;
  // The API agent escalates: the Mobile lead hears it, not the Director; its fan-out is stopped; UI and Web go on.
  let x = step(r, 'api', { escalate: 'The schema is missing' });
  r = x.run;
  ok(who(x) === 'lead' && /API agent escalated: The schema is missing/.test(acts(x)[0].context.escalation) && acts(x)[0].context.returned.branch === 'backend', 'escalate: an employee\'s escalation goes to its own manager');
  ok(x.effects.some(e => e.type === 'cancel') && !tokenOf(r, 'data') && !tokenOf(r, 'sync') && tokenOf(r, 'uia') && tokenOf(r, 'wa'), 'escalate: its fan-out is stopped; the other branches go on');
  ok(!tokenOf(r, 'manager'), 'escalate: the Director is not disturbed');
  // The Mobile lead cannot solve it and escalates in turn: the Director hears it, and UI's work is taken back.
  x = step(r, 'lead', { escalate: 'Nobody here can decide the schema' });
  r = x.run;
  ok(who(x) === 'manager' && /Mobile lead escalated/.test(acts(x)[0].context.escalation) && acts(x)[0].context.returned.branch === 'mobile', 'escalate: a manager\'s escalation goes up to its own manager');
  ok(x.effects.some(e => e.type === 'cancel') && !tokenOf(r, 'uia') && !r.tokens.some(t => t.branch && t.branch.home === 'lead') && tokenOf(r, 'wa'), 'escalate: its department\'s work is stopped; Web goes on');
  const bad = refuse(r, 'manager', { escalate: 'help' });
  ok(!bad.ok && /nobody to escalate to/.test(bad.error), 'escalate: the Director has nobody above');
  // The Director sends Mobile out again: the lead starts over with its branches free.
  x = step(r, 'manager', { summary: 'Use schema v2', send: [{ branch: 'mobile', message: 'Schema v2 it is' }] });
  r = x.run;
  ok(who(x) === 'lead' && E.requirements(r, tokenOf(r, 'lead').id).branches.list.every(b => !b.out), 'escalate: sent out again, the manager starts with every branch back');
  // The runner escalating a stuck step (a stall, a crash) takes the same road.
  r = step(r, 'lead', { summary: 'go', send: ['ui'] }).run;
  x = E.escalate(r, tokenOf(r, 'uia').id, 'The UI agent stopped answering');
  ok(x.ok && who(x) === 'lead' && /stopped answering/.test(acts(x)[0].context.escalation), 'escalate: a step the runner gives up on goes to its own manager too');
}

// ─── Corners ───
{
  // An employee in a factory with branches is told it has none to send.
  let r = E.start(E.createRun({ id: 'c0', project: 'p', factory: branched(), task: 't' })).run;
  r = step(r, 'manager', { summary: 'go', send: ['web'] }).run;
  const bad = refuse(r, 'wa', { summary: 'done', send: ['web'] });
  ok(!bad.ok && /no branches to send out/.test(bad.error), 'corner: send from a step without branches is refused');

  // A waiting manager sends a branch that comes straight back (nothing picked): the return is not lost.
  r = E.start(E.createRun({ id: 'c1', project: 'p', factory: branched(), task: 't' })).run;
  r = step(r, 'manager', { summary: 'go', send: ['mobile'] }).run;
  r = step(r, 'lead', { summary: 'ui only', send: ['ui'] }).run;
  const seat = r.tokens.find(t => t.nodeId === 'lead');
  let x = E.handoff(r, seat.id, { summary: 'backend, nothing to do', send: ['backend'], answers: { dParts: [] } });
  const after = x.ok && x.run.tokens.find(t => t.nodeId === 'lead');
  ok(seat.status === 'idle' && x.ok && after.status === 'work' && after.woke.branch === 'backend' && acts(x).filter(a => a.employeeId === 'lead' && a.context.returned.branch === 'backend').length === 1,
    'corner: a branch that comes straight back to a manager that was waiting wakes it with that return');
  ok(!E.branchesIn(x.run).find(b => b.rosterId === 'lead').list.find(b => b.id === 'backend').out && !x.run.returns, 'corner: and it is neither out nor queued twice');

  // A branch is not sent out again while its return is unread.
  r = E.start(E.createRun({ id: 'c2', project: 'p', factory: branched(), task: 't' })).run;
  r = step(r, 'manager', { summary: 'go', send: ['mobile', 'web'] }).run;
  r = step(r, 'wa', { summary: 'site' }).run;
  r = step(r, 'wr', { summary: 'ok', answers: { dOk: 'yes' } }).run;            // Web is back: the Director is reading it
  r = step(r, 'lead', { summary: 'nothing to do here', finish: true }).run;   // Mobile comes back meanwhile: queued
  x = refuse(r, 'manager', { summary: 'again', send: ['mobile'] });
  ok(r.returns.dir.length === 1 && !x.ok && /have not read its return yet/.test(x.error), 'corner: a branch whose return is unread cannot be sent out again');
  x = step(r, 'manager', { summary: 'read on', send: ['web'] });
  ok(acts(x).some(a => a.employeeId === 'manager' && a.context.returned.branch === 'mobile') && who(x) === 'manager,wa', 'corner: sending another one meanwhile is fine, and the unread return comes next');

  // A manager with branches under a Director without any (reached over the plain "out").
  const under = () => {
    const f = branched();
    delete f.nodes.find(n => n.id === 'dir').branches;
    f.nodes = f.nodes.filter(n => !['wa', 'wr', 'dOk'].includes(n.id));
    f.roster = f.roster.filter(p => !['wa', 'wr'].includes(p.id));
    f.edges = f.edges.filter(e => !['eWeb', 'eWebRev', 'eWebOk', 'eWebNo', 'eWebBack'].includes(e.id));
    f.edges.find(e => e.id === 'eMobile').sourceHandle = 'out';
    f.edges.find(e => e.id === 'eLeadFin').maxRounds = 3;
    return f;
  };
  ok(validateFactory(under()).ok, 'corner: a manager with branches under a Director without branches is valid');
  r = E.start(E.createRun({ id: 'c3', project: 'p', factory: under(), task: 't' })).run;
  r = step(r, 'manager', { summary: 'go' }).run;
  r = step(r, 'lead', { summary: 'split', send: ['backend', 'ui'], answers: { dParts: ['api', 'data'] } }).run;
  x = E.handoff(r, r.tokens.find(t => t.nodeId === 'lead').id, { escalate: 'I am stuck' });
  ok(x.ok && who(x) === 'manager' && /Mobile lead escalated: I am stuck/.test(acts(x)[0].context.escalation) && x.effects.some(e => e.type === 'cancel') && x.effects.some(e => e.type === 'merge'),
    'corner: its escalation reaches the Director, and its department\'s work is stopped and brought back');
  ok(x.ok && x.run.tokens.length === 1 && Object.keys(x.run.workspaces).join() === 'main' && !Object.keys(x.run.groups).length && !x.run.returns, 'corner: nothing is left behind: no tokens, workspaces, groups or returns');
  x = step(x.run, 'manager', { summary: 'never mind', finish: true });
  ok(x.run.status === 'finishing' && x.run.tokens.length === 1, 'corner: the Director can then finish cleanly');
  r = E.start(E.createRun({ id: 'c3b', project: 'p', factory: under(), task: 't' })).run;
  r = step(r, 'manager', { summary: 'go' }).run;
  r = step(r, 'lead', { summary: 'ui', send: ['ui'] }).run;
  r = step(r, 'uia', { summary: 'a' }).run;
  r = step(r, 'uir', { summary: 'b' }).run;
  x = step(r, 'lead', { summary: 'done', finish: true });
  ok(who(x) === 'manager' && x.run.tokens.length === 1 && x.run.tokens[0].nodeId === 'dir' && acts(x)[0].context.summary === 'done', 'corner: and its Finish goes to the Director as an ordinary step');

  // A manager without branches inside a branch: it runs its one loop like any step.
  const plain = () => {
    const f = branched();
    delete f.nodes.find(n => n.id === 'lead').branches;
    f.nodes = f.nodes.filter(n => !['dParts', 'api', 'data', 'sync', 'jParts'].includes(n.id));
    f.roster = f.roster.filter(p => !['api', 'data', 'sync'].includes(p.id));
    f.edges = f.edges.filter(e => !['eBackend', 'eApi', 'eData', 'eSync', 'eNone', 'eApiJ', 'eDataJ', 'eSyncJ', 'eBackendBack'].includes(e.id));
    f.edges.find(e => e.id === 'eUi').sourceHandle = 'out';
    f.edges.find(e => e.id === 'eUiBack').maxRounds = 1;
    return f;
  };
  const pv = validateFactory(plain());
  ok(pv.ok && warns(pv, 'manager-no-branches'), 'corner: a manager without branches inside a branch is valid, with the warning');
  const nf = normalizeFactory(plain());
  ok(managerNodeOf(nf, branchTree(nf), 'uia') === 'dir' && managerNodeOf(nf, branchTree(nf), 'lead') === 'dir', 'corner: its people answer to the nearest manager that has branches');
  r = E.start(E.createRun({ id: 'c4', project: 'p', factory: plain(), task: 't' })).run;
  r = step(r, 'manager', { summary: 'go', send: ['mobile'] }).run;
  const round = (run) => {
    run = step(run, 'lead', { summary: 'go on' }, { treeHash: 'h' }).run;
    run = step(run, 'uia', { summary: 'a' }, { treeHash: 'h' }).run;
    const back = step(run, 'uir', { summary: 'b' }, { treeHash: 'h' });
    return back;
  };
  x = round(r);
  ok(who(x) === 'lead' && x.run.edgeCounts.eUiBack === 1, 'corner: its loop goes round once');
  r = step(x.run, 'lead', { summary: 'done', finish: true }).run;
  r = step(r, 'manager', { summary: 'again', send: ['mobile'] }).run;
  ok(!r.edgeCounts.eUiBack && !Object.keys(r.fingerprints).some(k => k.startsWith('uia|')), 'corner: a new round of the branch starts that loop afresh, though it belongs to a manager without branches');
  x = round(r);
  ok(who(x) === 'lead' && !x.run.history.slice(-3).some(h => h.type === 'limit'), 'corner: so round 2 goes round as round 1 did');
  x = E.handoff(x.run, tokenOf(x.run, 'lead').id, { escalate: 'stuck' });
  ok(x.ok && who(x) === 'manager' && acts(x)[0].context.returned.branch === 'mobile', 'corner: and an escalation from it goes to that same nearest manager');
}

// ─── Review round 1 (F29, F30, F32, F34, F35) ───
{
  // F32: a factory made before the rename stores "Manager"; it is read as Director where shown, and a chosen name is kept.
  const old = () => { const f = standard(); f.roster[0].name = 'Manager'; f.roster[0].persona = 'You are the Manager of this factory. You own the task.'; f.nodes.find(n => n.id === 'mgr').label = 'Manager: next card'; return f; };
  ok(shownName({ id: 'manager', name: 'Manager' }) === 'Director' && shownName({ id: 'manager', name: 'Boss' }) === 'Boss' && shownName({ id: 'emp1', name: 'Manager' }) === 'Manager',
    'old words: the top person called "Manager" (the old default) is shown as Director; a chosen name, and an employee called Manager, are kept');
  ok(shownLabel({ type: 'manager', label: 'Manager' }) === 'Director' && shownLabel({ type: 'manager', label: 'Manager: next card' }) === 'Director: next card' && shownLabel({ type: 'manager', label: 'Lead' }) === 'Lead'
    && shownLabel({ type: 'manager', employeeId: 'x', label: 'Manager' }) === 'Manager' && shownLabel({ type: 'employee', label: 'Manager' }) === 'Manager', 'old words: only the Director\'s own node label is read anew');
  ok(shownPersona('You are the Manager of this factory. You own it.') === 'You are the Director of this factory. You own it.' && shownPersona('I manage.') === 'I manage.' && /^You are the Director/.test(DEFAULT_MANAGER_PERSONA), 'old words: the old default persona\'s opening too');
  const v2 = E.start(E.createRun({ id: 'o2', project: 'p', factory: old(), task: 't', v: 2 }));
  const x2 = step(v2.run, 'manager', { summary: 'plan', answers: { dPlan: 'yes' } });
  ok(acts(x2)[0].context.from.name === 'Director' && acts(x2)[0].context.from.label === 'Director: next card' && v2.run.snapshot.roster[0].persona.startsWith('You are the Director') && v2.run.v === 2,
    'old words: a run started today from an old factory says Director to everyone (its own copy; the stored factory is untouched)');
  const stored = old();
  E.createRun({ id: 'o3', project: 'p', factory: stored, task: 't', v: 2 });
  ok(stored.roster[0].name === 'Manager' && stored.nodes.find(n => n.id === 'mgr').label === 'Manager: next card', 'old words: nothing given to the run is rewritten');
  const v1 = E.start(E.createRun({ id: 'o1', project: 'p', factory: old(), task: 't' }));
  const x1 = step(v1.run, 'manager', { summary: 'plan', answers: { dPlan: 'yes' } });
  ok(acts(x1)[0].context.from.name === 'Manager' && !('v' in v1.run) && v1.run.tokens.every(t => !('told' in t)) && x1.run.tokens.every(t => !('told' in t)), 'old words: a version 1 run folds exactly as it did (its own words, no new field)');

  // F35: from version 2 every step keeps what it was given, so a restart before delivery loses nothing.
  ok(x2.run.tokens[0].told && x2.run.tokens[0].told.summary === 'plan', 'told: a step in a version 2 run keeps what it was given, branches or not');
  const under = () => {
    const f = branched();
    delete f.nodes.find(n => n.id === 'dir').branches;
    f.nodes = f.nodes.filter(n => !['wa', 'wr', 'dOk'].includes(n.id));
    f.roster = f.roster.filter(p => !['wa', 'wr'].includes(p.id));
    f.edges = f.edges.filter(e => !['eWeb', 'eWebRev', 'eWebOk', 'eWebNo', 'eWebBack'].includes(e.id));
    f.edges.find(e => e.id === 'eMobile').sourceHandle = 'out';
    f.edges.find(e => e.id === 'eLeadFin').maxRounds = 3;
    f.edges.find(e => e.id === 'eMobile').requireNote = true;
    return f;
  };
  let r = E.start(E.createRun({ id: 'u1', project: 'p', factory: under(), task: 't' })).run;
  const u = step(r, 'manager', { summary: 'go', notes: { eMobile: 'Build it this way' } });
  const seat = u.run.tokens.find(t => t.nodeId === 'lead');
  ok(!seat.branch && seat.told && seat.told.message === 'Build it this way' && seat.told.from.name === 'Director', 'told: a manager reached over a plain "out" keeps what it was sent with');

  // F29: notes waiting for a manager go with the return and stay on its seat.
  const noted = () => { const f = branched(); f.edges.push({ id: 'nUir', kind: 'note', source: 'uir', target: 'lead' }); return f; };
  r = E.start(E.createRun({ id: 'n1', project: 'p', factory: noted(), task: 't' })).run;
  r = step(r, 'manager', { summary: 'go', send: ['mobile'] }).run;
  r = step(r, 'lead', { summary: 'ui', send: ['ui'] }).run;
  r = step(r, 'uia', { summary: 'a' }).run;
  let x = step(r, 'uir', { summary: 'b', notes: { nUir: 'Mind the header' } });
  const woke = x.run.tokens.find(t => t.nodeId === 'lead').woke;
  ok(acts(x)[0].context.notes[0].text === 'Mind the header' && woke.notes[0].text === 'Mind the header' && !x.run.inbox.lead, 'notes: a note for a manager arrives with the return and is kept on its seat');
  ok(E.wokeContext(woke).notes[0].text === 'Mind the header' && E.wokeContext(woke).returned.branch === 'ui', 'notes: so a restart tells the return again with its note');
  x = step(x.run, 'lead', { summary: 'done', finish: true });
  ok(!x.run.tokens.some(t => t.woke && t.nodeId === 'lead'), 'notes: and it is gone once the manager has handed off');

  // F30: a Join that leads straight back to the manager: a merge conflict there is the manager's to hear.
  r = E.start(E.createRun({ id: 'j1', project: 'p', factory: branched(), task: 't' })).run;
  r = step(r, 'manager', { summary: 'go', send: ['mobile'] }).run;
  r = step(r, 'lead', { summary: 'backend', send: ['backend'], answers: { dParts: ['api', 'data'] } }).run;
  r = step(r, 'api', { summary: 'a' }).run;
  x = step(r, 'data', { summary: 'd' });
  const leadSeat = x.run.tokens.find(t => t.nodeId === 'lead');
  const joinMerge = x.effects.find(e => e.type === 'merge' && e.from.length === 2);
  ok(joinMerge && joinMerge.abort === true && joinMerge.contTokenId === leadSeat.id && x.run.tokens.some(t => t.id === joinMerge.contTokenId), 'join: its merge names the manager\'s seat (a token that exists), so a conflict becomes a notice with the return');
  ok(x.effects.indexOf(joinMerge) < x.effects.findIndex(e => e.type === 'activate'), 'join: and it is merged before the manager is told');
  // A Join that goes on inside the branch keeps its own continuation, as before.
  const onward = branched();
  onward.nodes.push({ id: 'chk', type: 'employee', employeeId: 'sync', label: 'Check' });
  onward.edges.find(e => e.id === 'eBackendBack').target = 'chk';
  onward.edges.push({ id: 'eChk', source: 'chk', target: 'lead' });
  onward.edges = onward.edges.filter(e => !['eSync', 'eSyncJ'].includes(e.id));
  onward.nodes = onward.nodes.filter(n => n.id !== 'sync');
  onward.nodes.find(n => n.id === 'dParts').decision.options = [{ id: 'api', label: 'API' }, { id: 'data', label: 'Data' }];
  ok(validateFactory(onward).ok, 'join: the example with a step after the Join is valid');
  r = E.start(E.createRun({ id: 'j2', project: 'p', factory: onward, task: 't' })).run;
  r = step(r, 'manager', { summary: 'go', send: ['mobile'] }).run;
  r = step(r, 'lead', { summary: 'backend', send: ['backend'], answers: { dParts: ['api', 'data'] } }).run;
  r = step(r, 'api', { summary: 'a' }).run;
  x = step(r, 'data', { summary: 'd' });
  const m2 = x.effects.find(e => e.type === 'merge' && e.from.length === 2);
  ok(m2 && !m2.abort && x.run.tokens.some(t => t.id === m2.contTokenId && t.nodeId === 'chk'), 'join: a Join that goes on to a step keeps its own continuation');
  const esc = E.escalate(x.run, m2.contTokenId, 'Merging failed');
  ok(esc.ok && who(esc) === 'lead' && /Merging failed/.test(acts(esc)[0].context.escalation), 'join: and a conflict there goes to the branch\'s manager');

  // F34: after a manager's own escalation, what it had out reads as stopped, not back.
  r = E.start(E.createRun({ id: 's1', project: 'p', factory: branched(), task: 't' })).run;
  r = step(r, 'manager', { summary: 'go', send: ['mobile'] }).run;
  r = step(r, 'lead', { summary: 'go', send: ['ui', 'backend'], answers: { dParts: ['api'] } }).run;
  r = step(r, 'api', { summary: 'api back' }).run;                       // Backend is back; UI is still out
  r = E.handoff(r, tokenOf(r, 'lead').id, { escalate: 'Stuck' }).run;   // UI is taken back
  r = step(r, 'manager', { summary: 'try again', send: ['mobile'] }).run;
  let bl = Object.fromEntries(E.requirements(r, tokenOf(r, 'lead').id).branches.list.map(b => [b.id, b]));
  ok(bl.ui.stopped === true && !bl.ui.out && bl.ui.round === 1 && !bl.backend.stopped && bl.backend.round === 1, 'stopped: a round that was taken back reads as stopped; one that returned reads as back');
  r = step(r, 'lead', { summary: 'ui again', send: ['ui'] }).run;
  ok(!r.branchStopped && E.branchesIn(r).find(b => b.rosterId === 'lead').list.find(b => b.id === 'ui').round === 2, 'stopped: sent out again, it is out on its next round');
}

// ─── What people are told (F34, F36, F37), and the layout of a factory written as text ───
{
  const f = normalizeFactory(branched());
  const paths = { worktree: '/w', branch: 'b', parentBranch: 'main' };
  const leadPrompt = systemPromptFor({ factory: f, employee: f.roster.find(x => x.id === 'lead'), project: 'p', paths });
  ok(/its work is merged into yours/.test(leadPrompt) && /also while you are in the middle of a turn/.test(leadPrompt) && /do not leave half-made edits/.test(leadPrompt), 'prompt: a manager is told that each returning branch is merged into its own folder, also mid-turn');
  ok(/its work is merged into yours/.test(systemPromptFor({ factory: f, employee: f.roster.find(x => x.id === 'manager'), project: 'p', paths })), 'prompt: the Director with branches is told the same');
  let r = E.start(E.createRun({ id: 'p1', project: 'p', factory: branched(), task: 't' })).run;
  r = step(r, 'manager', { summary: 'go', send: ['mobile'] }).run;
  r = step(r, 'lead', { summary: 'go', send: ['ui'] }).run;
  r = E.handoff(r, r.tokens.find(t => t.nodeId === 'lead').id, { escalate: 'Stuck' }).run;
  const again = step(r, 'manager', { summary: 'again', send: ['mobile'] });
  const msg = stepMessage({ run: again.run, effect: acts(again)[0], req: E.requirements(again.run, tokenOf(again.run, 'lead').id), wsPath: '/w' });
  ok(/"UI": stopped in round 1 \(it was taken back when you escalated; it did not come back\)/.test(msg) && !/"UI": back/.test(msg), 'prompt: a round that was stopped reads "stopped in round 1", not "back"');
  const tool = (name) => TOOLS.find(t => t.name === name);
  const perm = tool('factory_permission');
  ok(/The Director only: with an allow, rule/.test(perm.description) && /^Director only/.test(perm.inputSchema.properties.decisions.items.properties.rule.description) && /^Director only/.test(perm.inputSchema.properties.decisions.items.properties.ruleFor.description),
    'tool text: a rule on a decision, and ruleFor, are the Director\'s only');
  ok(/while it waits for its branches/.test(tool('factory_message').description) && !/otherwise hand them a job with factory_delegate when it is your turn\.'?$/.test(tool('factory_message').description), 'tool text: factory_message says a waiting manager can be told, and what a manager does otherwise');

  // Written as text (no positions): each branch gets its own columns, so a department's box holds only its own steps.
  const laid = layoutFactory(branched());
  const at = Object.fromEntries(laid.nodes.map(n => [n.id, n.position]));
  const mobile = ['lead', 'dParts', 'api', 'data', 'sync', 'jParts', 'uia', 'uir'], web = ['wa', 'wr', 'dOk'];
  const maxMobile = Math.max(...mobile.map(id => at[id].x + 240)), minWeb = Math.min(...web.map(id => at[id].x));
  ok(minWeb > maxMobile && Math.max(...['dParts', 'api', 'data', 'sync', 'jParts'].map(id => at[id].x + 240)) < Math.min(at.uia.x, at.uir.x), 'layout: the Web branch lies beside the Mobile department, and Backend beside UI inside it');
  ok(new Set(laid.nodes.map(n => n.position.x + ',' + n.position.y)).size === laid.nodes.length, 'layout: no two steps on one spot');
  const flat = layoutFactory(standard());
  ok(new Set(flat.nodes.map(n => n.position.x + ',' + n.position.y)).size === flat.nodes.length && flat.nodes.find(n => n.id === 'start').position.y === 0, 'layout: a factory without branches is laid out as before');
}

// ─── A department's Finish leading on (docs/build/redesign-7a.md, 2.1.1) ───
{
  const fo = (fn) => { const f = finishOnward(); if (fn) fn(f); return validateFactory(f); };
  const msgs = (r) => r.errors.map(e => e.code + ': ' + e.message).join(' | ');
  // V1
  let v = fo();
  ok(v.ok && !v.errors.length, 'V1 finish onward: the example validates with no errors' + (v.ok ? '' : ' ' + msgs(v)));
  const t = branchTree(normalizeFactory(finishOnward()));
  ok(t.nodeBranch.get('webtester')?.home === 'dir' && t.nodeBranch.get('webtester')?.id === 'web' && t.nodeBranch.get('dOk')?.id === 'web' && !t.problems.length, 'V1 finish onward: Web tester and Approved? sit in the Director\'s branch "Web"');
  // V2
  v = fo(f => { f.edges.find(e => e.id === 'eLeadFin').target = 'end'; });
  const fin2 = v.errors.filter(e => e.edgeId === 'eLeadFin' || e.code === 'finish-not-parent');
  ok(has(v, 'finish-not-parent') && v.errors.some(e => e.code === 'finish-not-parent' && e.message === 'The Finish of "Web lead" must stay in "Director"\'s branch "Web": go back to "Director", or on to a step of that branch.'),
    'V2 finish onward: Finish to End is refused, in the new words' + ' ' + msgs(v));
  ok(fin2.length === 1 && !has(v, 'branch-escapes'), 'V2 finish onward: one message for that edge, not two');
  v = fo(f => { f.edges.find(e => e.id === 'eLeadFin').target = 'start'; });
  ok(has(v, 'finish-not-parent'), 'V2 finish onward: Finish to Start is refused too');
  // V3: a node of a sibling department, and a step of another of the Director's branches.
  const twoDepts = (f) => {
    f.roster.push({ id: 'applead', name: 'App lead', persona: 'Runs the app.', role: 'manager', department: 'App' }, { id: 'appdev', name: 'App dev', persona: 'Builds the app.' });
    f.nodes.find(n => n.id === 'dir').branches.push({ id: 'app', name: 'App' });
    f.nodes.push({ id: 'applead', type: 'manager', employeeId: 'applead', label: 'App lead', branches: [{ id: 'build', name: 'Build' }], position: { x: 480, y: 500 } },
      { id: 'appdev', type: 'employee', employeeId: 'appdev', label: 'App dev', position: { x: 720, y: 500 } });
    f.edges.push({ id: 'eApp', source: 'dir', sourceHandle: 'app', target: 'applead' }, { id: 'eBuild', source: 'applead', sourceHandle: 'build', target: 'appdev' },
      { id: 'eBuildBack', source: 'appdev', target: 'applead' }, { id: 'eAppFin', source: 'applead', sourceHandle: 'finish', target: 'dir' });
  };
  ok(fo(twoDepts).ok, 'V3 finish onward: (control) the example with a second department, App, is valid');
  v = fo(f => { twoDepts(f); f.edges.find(e => e.id === 'eLeadFin').target = 'appdev'; });
  ok(!v.ok && (has(v, 'finish-not-parent') || has(v, 'branch-shared') || has(v, 'branch-escapes')), 'V3 finish onward: Finish to a node of a sibling department is refused (' + v.errors.map(e => e.code).join(',') + ')');
  v = fo(f => { f.edges.find(e => e.id === 'eLeadFin').target = 'designer'; });
  ok(!v.ok && v.errors.filter(e => ['finish-not-parent', 'branch-shared', 'branch-escapes'].includes(e.code)).length >= 1, 'V3 finish onward: Finish to a step of the Director\'s other branch (Design) is refused (' + v.errors.map(e => e.code).join(',') + ')');
  // V4: its own department.
  v = fo(f => { f.edges.find(e => e.id === 'eLeadFin').target = 'shelldev'; });
  ok(has(v, 'branch-shared') && !v.errors.some(e => e.code === 'finish-not-parent'), 'V4 finish onward: Finish into its own department is refused as branch-shared (' + v.errors.map(e => e.code).join(',') + ')');
  // V5: the route back needs a round limit.
  v = fo(f => { f.edges.find(e => e.id === 'eOkNo').maxRounds = 0; });
  ok(has(v, 'loop-no-limit') && v.errors.some(e => e.code === 'loop-no-limit' && /Web lead/.test(e.message) && /Web tester/.test(e.message)), 'V5 finish onward: the route back into Web lead without a round limit is loop-no-limit');
  ok(fo().ok, 'V5 finish onward: with one it passes');
  // V6: on to another manager's node in the same branch of the parent.
  const chain = (f) => {
    twoDepts(f);
    f.nodes.find(n => n.id === 'dir').branches = f.nodes.find(n => n.id === 'dir').branches.filter(b => b.id !== 'app');
    f.edges = f.edges.filter(e => e.id !== 'eApp');
    f.edges.find(e => e.id === 'eLeadFin').target = 'applead';
    f.edges.find(e => e.id === 'eAppFin').target = 'webtester';
  };
  v = fo(chain);
  const t6 = branchTree(normalizeFactory((() => { const f = finishOnward(); chain(f); return f; })()));
  ok(v.ok, 'V6 finish onward: Finish on to another manager in the same branch of the Director validates' + (v.ok ? '' : ' ' + msgs(v)));
  ok(t6.managers.get('applead')?.parent === 'dir' && t6.managers.get('applead')?.parentBranch === 'web' && t6.nodeBranch.get('webtester')?.id === 'web', 'V6 finish onward: and that manager is the Director\'s child, in its branch "Web"');
  // The hint for an unwired manager's Finish.
  v = fo(f => { f.edges = f.edges.filter(e => e.id !== 'eLeadFin'); });
  ok(v.errors.some(e => e.code === 'output-unwired' && e.fix === 'Connect its Finish to its own manager, or on to the next step of that manager\'s branch.'), 'finish onward: an unwired Finish says where it may go');
  // The Director's Finish still goes only to End.
  v = fo(f => { f.edges.find(e => e.id === 'eFin').target = 'webtester'; });
  ok(has(v, 'finish-not-end'), 'finish onward: the Director\'s Finish still goes only to End');
}

// ─── V-old: every factory from before phase 7a is judged exactly as at the base commit ───
{
  const norm = (s) => s.replace(/\r\n/g, '\n');
  const golden = JSON.parse(norm(readFileSync(new URL('./fixtures/validate-golden.json', import.meta.url), 'utf-8')));
  const v1Journal = JSON.parse(norm(readFileSync(new URL('./fixtures/factory-journal-v1.json', import.meta.url), 'utf-8')));
  const cases = voldCases({ standard, branched, factoryTemplates, v1Journal });
  const names = Object.keys(golden.results);
  ok(cases.length === names.length && cases.every(([n]) => names.includes(n)), `V-old: the same ${names.length} factories as the golden`);
  const bad = cases.filter(([n, f]) => JSON.stringify(validateFactory(f)) !== JSON.stringify(golden.results[n])).map(([n]) => n);
  ok(!bad.length, 'V-old: every one validates with the same errors and warnings, in the same order and words, as at 47bac06d' + (bad.length ? ': differs for ' + bad.join(', ') : ''));
}

// ─── A refused Finish is said in its edge's turn, in the order of 47bac06d (UAT WC-21) ───
// The sequences recorded from the base commit's validator, with what 2.1.1 changes: one message per
// edge (the walk's escape for the same End, or its branch-shared, is not said beside it).
{
  const codes = (f) => validateFactory(f).errors.map(e => e.code + (e.edgeId ? '@' + e.edgeId : ''));
  const a = branched(); a.edges.find(e => e.id === 'eLeadFin').target = 'end'; a.edges.find(e => e.id === 'eWebOk').target = 'end';
  // base: finish-not-parent@eLeadFin, end-not-via-manager@eWebOk, node-unreachable, branch-escapes ×2, branch-open ×2
  ok(codes(a).join() === 'finish-not-parent@eLeadFin,end-not-via-manager@eWebOk,node-unreachable,branch-escapes,branch-open,branch-open', 'order: a Finish to End is said in its edge\'s turn, before the later edge\'s error: ' + codes(a).join());
  const b = branched(); const fe = b.edges.find(e => e.id === 'eLeadFin'); b.edges = b.edges.filter(e => e !== fe); b.edges.push(fe); fe.target = 'end';
  b.edges.unshift({ id: 'eX', kind: 'flow', source: 'wa', sourceHandle: 'out', target: 'end' });
  // base: end-not-via-manager@eX, finish-not-parent@eLeadFin, handle-many@eWebRev, branch-escapes ×2, branch-open
  ok(codes(b).join() === 'end-not-via-manager@eX,finish-not-parent@eLeadFin,handle-many@eWebRev,branch-escapes,branch-open', 'order: a Finish edge last in the list is said after the edges before it, before the handle checks: ' + codes(b).join());
  const c = branched(); c.edges.find(e => e.id === 'eLeadFin').target = 'wa';
  // base: finish-not-parent@eLeadFin, branch-shared, branch-open; now the walk's branch-shared alone says it
  ok(codes(c).join() === 'branch-shared,branch-open', 'order: a Finish into another branch is the walk\'s branch-shared, said once: ' + codes(c).join());
}

// ─── An Ask me inside a branch holds only that branch ───
{
  const f = branched();
  f.nodes.push({ id: 'askMe', type: 'ask', label: 'Colour?', ask: { prompt: 'Which colour?', replies: [{ id: 'red', label: 'Red' }] } });
  f.edges.find(e => e.id === 'eUiRev').target = 'askMe';
  f.edges.push({ id: 'eAsk', source: 'askMe', sourceHandle: 'red', target: 'uir' });
  ok(validateFactory(f).ok, 'ask: the example with an Ask me in the UI branch is valid');
  let r = E.start(E.createRun({ id: 'r4', project: 'p', factory: f, task: 't' })).run;
  r = step(r, 'manager', { summary: 'go', send: ['mobile', 'web'] }).run;
  r = step(r, 'lead', { summary: 'go', send: ['backend', 'ui'], answers: { dParts: ['api'] } }).run;
  const x = step(r, 'uia', { summary: 'Need a colour' });
  r = x.run;
  ok(x.effects.some(e => e.type === 'ask') && r.status === 'running' && tokenOf(r, 'api') && tokenOf(r, 'wa'), 'ask: the UI branch waits for the person; Backend and Web go on, the run is not held');
  const y = E.askReply(r, r.tokens.find(t => t.status === 'ask').id, 'red', 'Red please');
  ok(y.ok && who(y) === 'uir', 'ask: answered, the branch goes on');
}

// ─── A factory from before branches runs exactly as it did ───
{
  let r = E.start(E.createRun({ id: 'r5', project: 'p', factory: standard(), task: 't' })).run;
  // A stray field in a factory without branches is ignored, as it always was (an old journal replays as it did).
  const stray = refuse(r, 'manager', { summary: 'plan', send: ['x'], answers: { dPlan: 'yes' } });
  const x = step(r, 'manager', { summary: 'plan', answers: { dPlan: 'yes' } });
  ok(stray.ok && JSON.stringify(stray.run.tokens) === JSON.stringify(x.run.tokens) && JSON.stringify(stray.effects) === JSON.stringify(x.effects), 'legacy: a stray send is ignored where the factory has no branches at all');
  ok(who(x) === 'planner' && !('returns' in x.run) && !('branchRounds' in x.run) && x.run.tokens.every(t => !('branch' in t)), 'legacy: no branch state appears in its run');
  ok(E.requirements(x.run, tokenOf(x.run, 'planner').id).branches === undefined && E.branchesIn(x.run).length === 0, 'legacy: and no branches in what it is told');
}

// The guide's Finish onward example (factory_guide) is the fixture's shape and validates.
{
  const { FACTORY_GUIDE } = await import('../src/factory-guide.js');
  const i = FACTORY_GUIDE.indexOf('{ "name": "Finish onward"');
  const j = FACTORY_GUIDE.indexOf('] }', FACTORY_GUIDE.indexOf('"eOkNo"')) + 3;
  let g = null;
  try { g = JSON.parse(FACTORY_GUIDE.slice(i, j)); } catch { g = null; }
  const v = g && validateFactory(g);
  ok(v && v.ok && !v.warnings.length && g.edges.find(e => e.id === 'eLeadFin').target === 'webtester', 'guide: its Finish onward example is valid JSON that validates, the Finish leading on to Web tester');
  ok(/hands on to the next step of its parent's branch/.test(FACTORY_GUIDE) && /"autocompact": 400000/.test(FACTORY_GUIDE), 'guide: it describes Finish onward and per-employee auto-compact');
}

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
