#!/usr/bin/env node
/**
 * test-factory-view.mjs — src/factory-view.js (docs/build/redesign-7a.md
 * 2.3.1): the run view's model for fixed states of the Finish onward example
 * and the Mobile/Web example, held equal to scripts/fixtures/factory-view/*.json,
 * the files the web and Android clients draw from in their own tests.
 *
 * The r7 files are the approved mockup's run (a factory of its own, not one of
 * the examples): they are held to the same shapes here, row by row.
 *
 * Run: node scripts/test-factory-view.mjs            (compare)
 *      node scripts/test-factory-view.mjs --write    (write the files from the code)
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import * as E from '../src/factory-engine.js';
import { runView, listView, definitionTree, cardRun } from '../src/factory-view.js';
import { dryRunStep } from '../src/factory-dryrun.js';
import { MANAGER_ID } from '../src/factory-model.js';
import { finishOnward, branched } from './factory-fixtures.mjs';

const DIR = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'factory-view');
const WRITE = process.argv.includes('--write');
let failed = 0;
const ok = (c, l) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l); if (!c) failed++; };

const NOW = 1797806730000;              // the files' server clock
const BASE = Date.parse('2026-12-13T20:00:00Z');

function step(run, who, payload) {
  const t = E.tokensFor(run, who)[0];
  if (!t) throw new Error(`nobody waiting for ${who}`);
  const res = E.handoff(run, t.id, payload);
  if (!res.ok) throw new Error(`${who}: ${res.error}`);
  return res.run;
}

/** What the runner would know: chats by person, a minute per history line, each token here for 140 s. */
function liveOf(run, extra = {}) {
  const seqAt = {};
  for (const h of run.history) seqAt[h.seq] = new Date(BASE + h.seq * 60_000).toISOString().replace('.000Z', 'Z');
  const tokenSince = Object.fromEntries(run.tokens.map(t => [t.id, NOW - 140_000]));
  const chats = Object.fromEntries(run.snapshot.roster.map(r => [r.id, 'c_' + (r.id === MANAGER_ID ? 'dir' : r.id)]));
  return { now: NOW, short: 'r7', status: run.status, time: { activeMs: 2_320_000, since: new Date(NOW - 140_000).toISOString(), maxMinutes: 240 }, maxHandoffs: 100, costUsd: 3.12, chats, tokenSince, seqAt, permissions: [], ...extra };
}

// ─── States ───

/** Finish onward: Design back, Web lead's round 1 done, Web tester at work. */
function foAfter() {
  let r = E.start(E.createRun({ id: 'run_fo', project: 'p', factory: finishOnward(), task: 'Build the web shell' })).run;
  r = step(r, 'manager', { summary: 'Both', send: [{ branch: 'web', message: 'Build the shell' }, { branch: 'design', message: 'Tokens' }] });
  r = step(r, 'designer', { summary: 'tokens done' });
  r = step(r, 'manager', { summary: 'Design read' });
  r = step(r, 'weblead', { summary: 'Split', send: ['shell', 'panels'] });
  r = step(r, 'shelldev', { summary: 'shell built' });
  r = step(r, 'webreviewer', { summary: 'shell reviewed' });
  r = step(r, 'weblead', { summary: 'Shell read' });
  r = step(r, 'paneldev', { summary: 'panels built' });
  return step(r, 'weblead', { summary: 'Web shell done', finish: true });
}
/** Approved? said no: Web lead's round 2, Shell out again. */
function foRound2() {
  let r = step(foAfter(), 'webtester', { summary: 'Broken', answers: { dOk: 'no' }, notes: { eOkNo: 'The header overlaps' } });
  return step(r, 'weblead', { summary: 'Fix the header', send: ['shell'] });
}
/** Panels out with Panel dev at work (for the permissions). */
function foPanels() {
  let r = E.start(E.createRun({ id: 'run_fo', project: 'p', factory: finishOnward(), task: 'Build the web shell' })).run;
  r = step(r, 'manager', { summary: 'Web', send: ['web'] });
  return step(r, 'weblead', { summary: 'Split', send: ['shell', 'panels'] });
}
/** Mobile/Web finished, the person's decision waiting. */
function brFinished() {
  let r = E.start(E.createRun({ id: 'run_br', project: 'p', factory: branched(), task: 'Ship it' })).run;
  r = step(r, 'manager', { summary: 'Two tracks', send: ['mobile', 'web'] });
  r = step(r, 'lead', { summary: 'Split', send: ['backend', 'ui'], answers: { dParts: ['api', 'data'] } });
  r = step(r, 'api', { summary: 'api' });
  r = step(r, 'data', { summary: 'data' });
  r = step(r, 'uia', { summary: 'ui' });
  r = step(r, 'uir', { summary: 'ui ok' });
  while (E.tokensFor(r, 'lead').length) {
    const res = E.handoff(r, E.tokensFor(r, 'lead')[0].id, { summary: 'Mobile done', finish: true });
    r = res.ok ? res.run : step(r, 'lead', { summary: 'read' });
  }
  r = step(r, 'wa', { summary: 'site' });
  r = step(r, 'wr', { summary: 'needs work', answers: { dOk: 'no' } });
  r = step(r, 'wa', { summary: 'site again' });
  r = step(r, 'wr', { summary: 'fine', answers: { dOk: 'yes' } });
  while (E.tokensFor(r, 'manager').length) {
    const res = E.handoff(r, E.tokensFor(r, 'manager')[0].id, { summary: 'Shipped', finish: true });
    r = res.ok ? res.run : step(r, 'manager', { summary: 'read' });
  }
  return r;
}

const files = {};
{
  const r = foAfter();
  files['finish-onward-after.json'] = { about: 'The Finish onward example (2.1): Web lead has finished round 1 of Web shell; its Finish went on to Web tester, who works as the Director\'s Web branch. The department is \'after\'.', now: NOW, status: 'running', view: runView(r, liveOf(r)) };
}
{
  const r = foRound2();
  files['finish-onward-round2.json'] = { about: 'The same after Approved? said no: Web shell\'s round 2, Shell out as round 2, the route back counted (1 of 2).', now: NOW, status: 'running', view: runView(r, liveOf(r)) };
}
{
  const r = brFinished();
  const live = liveOf(r, { status: 'finishing', time: { activeMs: 2_460_000, since: '', maxMinutes: 480 }, maxHandoffs: 200, costUsd: 6.4 });
  files['branched-finished.json'] = { about: 'The Mobile/Web example (factory-fixtures.mjs branched()) finished: every clock still, the person\'s merge decision waiting.', now: NOW, status: 'finishing', view: runView(r, live) };
}
{
  // One of each waiting kind, as the server orders them.
  const r = foPanels();
  const perms = [
    { id: 'p7', employeeId: 'paneldev', employee: 'Panel dev', toolName: 'Bash', input: { command: 'pnpm build' }, decider: MANAGER_ID, passedBy: 'Web lead', passNote: 'I cannot allow commands in this run' },
    { id: 'p8', employeeId: 'shelldev', employee: 'Shell dev', kind: 'secret', toolName: 'secret_run', input: { secret: 'npm token', command: 'npm publish', envName: 'NPM_TOKEN' }, decider: MANAGER_ID },
    { id: 'p9', employeeId: 'shelldev', employee: 'Shell dev', toolName: 'Bash', input: { command: 'pnpm lint' }, decider: 'weblead' },
    { id: 'p10', employeeId: 'paneldev', employee: 'Panel dev', toolName: 'Bash', input: { command: 'cd apps/web && pnpm test' }, decider: MANAGER_ID, passedBy: 'Web lead', passNote: 'I cannot allow commands in this run' },
  ];
  // The Director's own request, waiting in its chat (managerMode normal).
  const own = [{ requestId: 'req_41', tool: 'Bash', summary: 'git log --oneline -5' }];
  const waiting = [
    ...runView(r, liveOf(r, { permissions: perms, ownPermissions: own })).waiting,
    ...askState().waiting,
    ...runView(r, liveOf(r, { secretsLocked: ['Play store key'], capHit: { which: 'maxHandoffs', limit: 200 }, pcsAway: [{ name: 'Faruhaan-PC', employees: ['Web tester', 'Panel dev'], overdue: true }, { name: 'Laptop', employees: ['Shell dev'], overdue: false }] })).waiting,
    ...runView(r, liveOf(r, { status: 'crashed', crash: { reason: 'Web reviewer stopped unexpectedly twice' } })).waiting,
    ...runView(brFinished(), liveOf(r, { status: 'finishing' })).waiting,
  ];
  files['waiting-kinds.json'] = { about: 'One of each kind of view.waiting the clients must draw, in the order the server sends them (what blocks most first). p9 is not here: it is still with Web lead. A secret\'s request has canRule false (a secret is answered each time). p10 runs in a folder (cwd, "In apps/web."). own:req_41 is the Director\'s own request in its chat: answered once, through the same permission action.', now: NOW, status: 'running', view: { ...runView(r, liveOf(r, { permissions: perms.slice(0, 2) })), waiting } };
}
{
  // Web lead escalates instead of finishing: its department's round was worked (UAT WC-8).
  const r = foEscalated();
  files['department-escalated.json'] = { about: 'Web lead escalated instead of finishing round 1: the department reads escalated, round 1 (never "Not started"); the Director reads the escalation now.', now: NOW, status: 'running', view: runView(r, liveOf(r)) };
}
/** Web sent, Web lead escalates at once. */
function foEscalated() {
  let r = E.start(E.createRun({ id: 'run_fo', project: 'p', factory: finishOnward(), task: 'Build the web shell' })).run;
  r = step(r, 'manager', { summary: 'Web', send: ['web'] });
  return step(r, 'weblead', { summary: 'Stuck', escalate: 'The design tokens are missing' });
}
function askState() {
  const f = finishOnward();
  // The Director's Design branch asks the person before the designer starts.
  f.nodes.push({ id: 'owner', type: 'ask', label: 'Owner', ask: { prompt: 'Which goes first in phase 2?\nPhase 1 is nearly in.', replies: [{ id: 'r1', label: 'Web chat, then Android' }, { id: 'r2', label: 'Android, then Web chat' }, { id: 'r3', label: 'Both at once' }] } });
  f.edges.find(e => e.id === 'eDesign').target = 'owner';
  for (const id of ['r1', 'r2', 'r3']) f.edges.push({ id: 'eOwn' + id, source: 'owner', sourceHandle: id, target: 'designer' });
  let r = E.start(E.createRun({ id: 'run_fo', project: 'p', factory: f, task: 't' })).run;
  r = step(r, 'manager', { summary: 'Design', send: ['design'] });
  return runView(r, liveOf(r));
}
{
  const def = E.createRun({ id: 'x', project: 'p', factory: finishOnward(), task: 't' }).snapshot;
  const old = JSON.parse(readFileSync(join(DIR, 'definition-tree.json'), 'utf8'));
  files['definition-tree.json'] = { ...old, tree: definitionTree(def) };
}
{
  // The list rows and the Kanban card's run from the same views.
  const after = files['finish-onward-after.json'].view, fin = files['branched-finished.json'].view;
  const old = JSON.parse(readFileSync(join(DIR, 'list-rows.json'), 'utf8'));
  const rows = [
    { id: 'run_mxwkr7', short: 'r7', factoryName: 'Finish onward', status: 'running', view: listView(after) },
    { id: 'run_mxwkr5', short: 'r5', factoryName: 'Branched', status: 'finishing', view: { ...listView(fin), short: 'r5' } },
    { id: 'run_mxwkr6', short: 'r6', factoryName: 'Finish onward', status: 'crashed', view: listView(runView(foPanels(), liveOf(foPanels(), { short: 'r6', status: 'crashed', time: { activeMs: 2_100_000, since: '', maxMinutes: 240 } }))) },
  ];
  files['list-rows.json'] = { about: old.about, now: NOW, runs: rows };
  const k = JSON.parse(readFileSync(join(DIR, 'kanban-tasks.json'), 'utf8'));
  const byCard = { k1: rows[0], k2: rows[1], k3: rows[2] };
  files['kanban-tasks.json'] = { ...k, tasks: k.tasks.map(t => { const { run, ...rest } = t; return byCard[t.id] ? { ...rest, run: cardRun(byCard[t.id]) } : rest; }) };
}

// ─── The Dry run route's steps (D5): the Finish onward example walked by hand ───
const dry = (() => {
  const f = finishOnward();
  const steps = [];
  let cur = null;
  const go = (who, action) => {
    const tokenId = who ? (cur.needs.find(n => n.who === who || n.name === who) || {}).tokenId : undefined;
    const a = tokenId ? { ...action, tokenId } : action;
    const res = dryRunStep({ definition: f, state: cur && cur.state, log: cur ? cur.log : [], action: a });
    const before = cur ? cur.log.length : 0;
    steps.push({ action: { ...action, ...(who ? { by: who } : {}) }, ok: res.ok, ...(res.ok ? { lines: res.log.slice(before), needs: res.needs.map(n => ({ name: n.name, status: n.status, ...(n.requirements && n.requirements.finishTo ? { finishTo: n.requirements.finishTo.label } : {}) })) } : { error: res.error }) });
    if (res.ok) cur = res;
  };
  go('', { type: 'start' });
  go('manager', { type: 'handoff', payload: { summary: 'Both', send: ['web', 'design'] } });
  go('designer', { type: 'handoff', payload: { summary: 'tokens' } });
  go('manager', { type: 'handoff', payload: { summary: 'read' } });
  go('weblead', { type: 'handoff', payload: { summary: 'Shell first', send: ['shell'] } });
  go('shelldev', { type: 'handoff', payload: { summary: 'built' } });
  go('webreviewer', { type: 'handoff', payload: { summary: 'reviewed' } });
  go('weblead', { type: 'handoff', payload: { summary: 'done', finish: true } });
  go('webtester', { type: 'handoff', payload: { summary: 'broken', answers: { dOk: 'no' } } });
  go('webtester', { type: 'handoff', payload: { summary: 'broken', answers: { dOk: 'no' }, notes: { eOkNo: 'The header overlaps' } } });
  go('weblead', { type: 'handoff', payload: { summary: 'Fix it', send: ['shell'] } });
  go('shelldev', { type: 'escalate', reason: 'Cannot run the browser' });
  return { about: 'POST /api/factories/dry-run, step by step over the Finish onward example (src/factory-dryrun.js): each action, the log lines it added (dryRunWords, the web Dry run\'s words) and who acts next. The first Approved? no comes without its note and is refused, as a real handoff would be.', definition: 'scripts/fixtures/factory-finish-onward.json', steps };
})();
files['../factory-dryrun.json'] = dry;

// The route's own refusals are single lines: no full stop at the end (F20, F170), the words the bundle's dryStep.js uses.
{
  const f = finishOnward();
  const started = dryRunStep({ definition: f, action: { type: 'start' } });
  const refusals = [
    dryRunStep({}),
    dryRunStep({ definition: f, action: { type: 'handoff' } }),
    dryRunStep({ definition: f, state: { nope: 1 }, action: { type: 'handoff', tokenId: 'x' } }),
    dryRunStep({ definition: f, state: started.state, log: started.log, action: { type: 'handoff', tokenId: 'nobody' } }),
    dryRunStep({ definition: f, state: started.state, log: started.log, action: { type: 'dance', tokenId: started.needs[0].tokenId } }),
  ];
  ok(refusals.every(r => r.ok === false && r.error && !/\.$/.test(r.error)), 'dry run: the route\'s refusals end without a full stop (F170): ' + refusals.map(r => r.error).join(' | '));
  const bundle = readFileSync(new URL('../tools/factory-flow/src/dryStep.js', import.meta.url), 'utf8');
  ok(['Nobody holds that step now', 'Fix the problems first: a factory that cannot run cannot be walked either'].every(w => bundle.includes(`'${w}'`) && refusals.concat([dryRunStep({ definition: { name: 'x', nodes: [], edges: [] }, action: { type: 'start' } })]).some(r => r.error === w)), 'dry run: the words the route shares with the bundle\'s dryStep.js are the same');
}

// ─── Compare (or write) ───
const norm = (s) => s.replace(/\r\n/g, '\n');
for (const [name, data] of Object.entries(files)) {
  const text = JSON.stringify(data, null, 2) + '\n';
  if (WRITE) { writeFileSync(join(DIR, name), text); console.log('wrote ' + name); continue; }
  const have = norm(readFileSync(join(DIR, name), 'utf8'));
  ok(have === text, `${name}: the code's output equals the file`);
  if (have !== text) {
    const a = have.split('\n'), b = text.split('\n');
    const i = a.findIndex((x, n) => x !== b[n]);
    console.log(`      first difference at line ${i + 1}:\n      file: ${a[i]}\n      code: ${b[i]}`);
  }
}

// ─── Checks the files alone cannot show ───
{
  const after = files['finish-onward-after.json'].view;
  const dept = after.departments.find(d => d.nodeId === 'weblead');
  ok(dept.state === 'after' && dept.after.nodeId === 'webtester', 'after: the department is "after", naming Web tester');
  const ar = after.tree.find(r => r.id === 'after:weblead');
  ok(ar && ar.parent === 'dept:weblead' && ar.state.dot === 'live' && ar.state.tag === 'max 2' && ar.target.chatId === 'c_webtester', 'after: the After Finish row stays in its department\'s frame, live, with "max 2"');
  ok(after.figures.since === NOW - after.figures.elapsedMs, 'figures: since is when the clock would read zero');
  const r2 = files['finish-onward-round2.json'].view;
  ok(r2.tree.find(r => r.id === 'after:weblead').state.tag === '1 of 2' && r2.tree.find(r => r.id === 'dept:weblead').k === 'round 2', 'round 2: the department reads round 2, the route back 1 of 2');
  ok(r2.out.some(o => o.home === 'weblead' && o.branch === 'shell' && o.round === 2), 'round 2: Shell is out as round 2');
  const fin = files['branched-finished.json'].view;
  const ticking = JSON.stringify(fin).includes('"since"');
  ok(!ticking && fin.tree.every(r => r.state.dot !== 'live'), 'finished: nothing ticks and no dot is live (an idle screen draws nothing)');
  const w = files['waiting-kinds.json'].view.waiting;
  ok(w.map(x => x.kind).join() === 'permission,permission,permission,permission,ask,secret,cap,pc-away,crash,finish', 'waiting: every kind, in the server\'s order');
  const p10 = w.find(x => x.id === 'p10');
  ok(p10 && p10.cwd === 'apps/web' && p10.mono === 'pnpm test' && /^In apps\/web\. Passed up by Web lead/.test(p10.why) && p10.rule === 'Bash(cd apps/web && pnpm test)', 'waiting: a command run in a folder gives cwd, the command without its cd, and the exact rule (UAT WC-23)');
  const own = w.find(x => x.id === 'own:req_41');
  ok(own && own.own === true && own.canRule === false && own.mono === 'git log --oneline -5' && own.head === 'Director wants to run a command', 'waiting: the Director\'s own request is the person\'s, answered once (UAT WC-9)');
  const ask = w.find(x => x.kind === 'ask');
  ok(ask && ask.head && ask.why && ask.branch && ask.branch.id === 'design' && !('other' in ask) && !('skip' in ask), 'waiting: an Ask has head, why and its branch; no other or skip (today\'s Ask me takes a reply)');
  {
    // The Director waiting on its own request: the line and its row say so.
    const r = foPanels();
    const v = runView(r, liveOf(r, { ownPermissions: [{ requestId: 'q1', tool: 'Bash', summary: 'ls' }] }));
    ok(v.line.startsWith('1 waiting on you') && v.lineTone === 'warn' && v.waiting[0].id === 'own:q1', 'own: the line counts the Director\'s own request (UAT WC-9): ' + v.line);
  }
  {
    // A stopped run has nothing out, and its tree says where each stopped (UAT WC-16).
    const v = runView(foPanels(), liveOf(foPanels(), { status: 'stopped', time: { activeMs: 2_320_000, since: '', maxMinutes: 240 } }));
    ok(v.out.length === 0 && v.line === 'Stopped' && !('since' in v.figures), 'stopped: no out rows, the clock still');
    const c = runView(foPanels(), liveOf(foPanels(), { status: 'crashed', crash: { reason: 'Crundi restarted', from: 'paused' }, time: { activeMs: 2_320_000, since: '', maxMinutes: 240 } }));
    ok(c.line === 'Paused, then stopped when Crundi restarted' && c.waiting.some(x => x.kind === 'crash'), 'crashed while paused: the line says both, and Recover waits (UAT WC-15)');
  }
  {
    const e = files['department-escalated.json'].view;
    const d = e.departments.find(x => x.nodeId === 'weblead');
    const row = e.tree.find(x => x.id === 'dept:weblead');
    ok(d.state === 'escalated' && d.round === 1 && row.sub !== 'Not started' && row.subTone === 'warn', 'escalated: the department\'s round counts as worked (UAT WC-8): ' + row.sub);
  }
  {
    // A Wait step: a still dot, never a live one (UAT WC-7).
    const t = runView(foPanels(), liveOf(foPanels()));
    ok(!t.tree.some(x => x.kind === 'step' && x.state.dot === 'live' && /Waiting at/.test(x.sub)), 'wait: no live dot on a Wait row');
  }
  // Done rows: a --t3 dot (idle) and the tick, never green (UAT WC-17).
  ok(!['finish-onward-after.json', 'branched-finished.json'].some(k => files[k].view.tree.some(x => x.state.tick && x.state.dot === 'ok')), 'done: ticked rows have the --t3 dot');
  // The live clock's start is the same on every answer (UAT WC-13).
  {
    const a = runView(foPanels(), liveOf(foPanels())), b = runView(foPanels(), { ...liveOf(foPanels()), now: NOW + 61_000 });
    ok(a.figures.since === b.figures.since && b.figures.elapsedMs === a.figures.elapsedMs + 61_000, 'figures: since stays put while elapsedMs moves with now');
  }
  // Every out row of a Director branch has no dept (UAT WC-11), and the branch's rounds (of) when capped.
  ok(files['finish-onward-after.json'].view.out.every(o => o.home !== 'dir' || !('dept' in o)) && files['finish-onward-after.json'].view.out.find(o => o.branch === 'web').of === 3, 'out: no empty dept; a capped department\'s rounds');
  ok(!w.some(x => x.id === 'p9'), 'waiting: a request still with a manager below the Director is not the person\'s');
  ok(w[0].canRule && w[0].rule === 'Bash(pnpm build)' && w[1].canRule === false && !('rule' in w[1]), 'waiting: "Allow for this run" offers the exact rule, never for a secret');
  ok(w[0].head === 'Panel dev, in Web shell, wants to run a command' && /Passed up by Web lead/.test(w[0].why), 'waiting: head and why are the server\'s words');
  // A paused run: the same rows, no timer anywhere, live dots parked.
  const p = runView(foAfter(), liveOf(foAfter(), { status: 'paused', time: { activeMs: 2_320_000, since: '', maxMinutes: 240 } }));
  ok(!JSON.stringify(p).includes('"since"') && p.tree.some(r => r.state.dot === 'parked') && !p.tree.some(r => r.state.dot === 'live'), 'paused: no since anywhere, live dots parked');
  // A factory without branches: the steps at work under the Director.
  const std = E.start(E.createRun({ id: 'run_s', project: 'p', factory: (await import('./factory-fixtures.mjs')).standard(), task: 't' })).run;
  const sv = runView(std, liveOf(std));
  ok(sv.tree.length === 1 && sv.tree[0].sub === 'Working' && sv.out.length === 0 && sv.line === 'Director, working', 'standard: the Director\'s row alone at the start, the line says who works');
}

// ─── The r7 files: the same shapes ───
{
  const shapeOf = (v) => (Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v);
  const keysOk = (a, b) => Object.keys(a).every(k => k in b || ['since', 'rule', 'head', 'why'].includes(k)) && Object.keys(b).every(k => k in a || ['since', 'rule'].includes(k));
  const sample = files['finish-onward-after.json'].view;
  for (const name of ['r7-running.json', 'r7-paused.json']) {
    const v = JSON.parse(readFileSync(join(DIR, name), 'utf8')).view;
    ok(Object.keys(sample).every(k => shapeOf(v[k]) === shapeOf(sample[k])), `${name}: the view's parts have the code's shapes`);
    ok(v.tree.every(r => keysOk(r, sample.tree[0]) && keysOk(r.state, sample.tree[0].state)), `${name}: every tree row has the code's fields`);
    ok(v.departments.every(d => keysOk(d, sample.departments[0])), `${name}: every department has the code's fields`);
    ok(v.waiting.filter(x => x.kind === 'permission').every(x => 'head' in x && 'why' in x), `${name}: permissions carry head and why`);
  }
}

// ─── The owner's try seeds (2.5): twice into a temp folder, never into the live data ───
{
  const { execFileSync } = await import('node:child_process');
  const { mkdtempSync, rmSync, existsSync, mkdirSync, readdirSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  let git = true;
  try { execFileSync('git', ['--version'], { stdio: 'ignore' }); } catch { git = false; }
  if (!git) console.log('SKIP  seeds: git is not on this machine');
  else {
    const tmp = mkdtempSync(join(tmpdir(), 'seed7a-'));
    const seedJs = join(dirname(fileURLToPath(import.meta.url)), 'seed-factory-try.mjs');
    // Its own projects folder (empty), never the one this process may have (UAT WC-30).
    const env = { ...process.env, CRUNDI_LIVE_DATA: join(tmp, 'no-live'), HOME: tmp, USERPROFILE: tmp, PROJECTS_DIR: join(tmp, 'projects'), TRY_DIR: '', DATA_DIR: '', DOTENV_PATH: '' };
    const run = (...a) => { try { return { ok: true, out: execFileSync(process.execPath, [seedJs, ...a], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) }; } catch (e) { return { ok: false, out: String(e.stdout || '') + String(e.stderr || '') }; } };
    const a = run(join(tmp, 'data'), 'phase7a', join(tmp, 'proj'));
    const b = run(join(tmp, 'data'), 'phase7a', join(tmp, 'proj'));
    const k = JSON.parse(readFileSync(join(tmp, 'data', 'kanban.json'), 'utf8')).phase7a;
    ok(a.ok && /added 12 cards/.test(a.out) && /skipped: "Crundi redesign \(Director\)" is not on this machine/.test(a.out) && k.tasks.length === 12, 'seeds: 12 cards, the Finish onward example; the live factory is skipped and said when absent');
    ok(new Set(k.tasks.map(t => t.status)).size === 4 && k.tasks.some(t => t.todos.length) && JSON.parse(readFileSync(join(tmp, 'data', 'media.json'), 'utf8')).items.some(m => m.link && m.link.type === 'task'), 'seeds: the four columns, subtasks and an attachment');
    ok(existsSync(join(tmp, 'data', 'factory-runs', 'run_seed7a01', 'events.jsonl')) && existsSync(join(tmp, 'proj', '.git')), 'seeds: the card\'s run is a journal, and the project a git repository');
    ok(b.ok && /nothing to change/.test(b.out), 'seeds: a second run changes nothing');
    // HOME is the temp folder here, so this is the child's ~/.config/crundi: never the real one.
    const live = run(join(tmp, '.config', 'crundi', 'data'), 'phase7a', join(tmp, 'proj2'));
    ok(!live.ok && /live server's data/.test(live.out) && !existsSync(join(tmp, '.config', 'crundi', 'data', 'kanban.json')), 'seeds: a folder in ~/.config/crundi is refused, and nothing is written there');
    // Decision 17: only inside the try's own folder (the data folder's parent). A folder given outside
    // it, or an alias naming a real project under the projects folder, is refused; nothing is made there.
    mkdirSync(join(tmp, 'projects', 'crundi'), { recursive: true });
    const out1 = run(join(tmp, 'try17', 'devdata'), 'try7a', join(tmp, 'elsewhere'));
    ok(!out1.ok && /outside this try's folder/.test(out1.out) && !existsSync(join(tmp, 'elsewhere')), 'seeds: a project folder outside the try is refused, and not made');
    const out2 = run(join(tmp, 'try17', 'devdata'), 'crundi', join(tmp, 'try17', 'devproj'));
    ok(!out2.ok && /The project "crundi" is .*outside this try's folder/.test(out2.out) && readdirSync(join(tmp, 'projects', 'crundi')).length === 0 && !existsSync(join(tmp, 'try17', 'devdata', 'kanban.json')),
      'seeds: an alias that names a real project under the projects folder is refused; nothing written there or in the try');
    try { rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* a temp folder */ }
  }
}

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
