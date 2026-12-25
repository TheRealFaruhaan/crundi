// A factory shaped like the approved mockup's (mockups/factory-redesign.html,
// #editor): the Director's branches Spec, Owner (an Ask me), Web, Design,
// Android and UAT; the Web lead's department with three branches, a review
// loop inside it, and its Finish leading on to the Web tester and Approved?
// in the Director's branch (the card's example of a Finish that continues).
// For the canvas pictures and scripts/test-factory-flow-idle.mjs. Positions
// come from layoutFactory.

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname, delimiter } from 'node:path';
import { fileURLToPath } from 'node:url';
import { branched } from '../../factory-fixtures.mjs';
import { factoryTemplates } from '../../../src/factory-templates.js';

const P = (id, name, model, extra = {}) => ({ id, name, persona: name + '.', model, effort: model === 'opus' ? 'high' : '', memory: 'fresh', ...extra });
const M = (id, name, dept) => P(id, name, 'opus', { role: 'manager', department: dept, memory: 'keep' });

export function redesign() {
  const roster = [
    { id: 'manager', name: 'Director', persona: 'Runs the redesign.', model: 'opus', effort: 'high', memory: 'keep' },
    P('specw', 'Spec writer', 'opus'),
    M('weblead', 'Web lead', 'Web shell'),
    P('shelldev', 'Shell dev', 'sonnet'), P('webrev', 'Web reviewer', 'opus'), P('paneldev', 'Panel dev', 'sonnet'), P('tokensdev', 'Tokens dev', 'sonnet'),
    P('webtester', 'Web tester', 'sonnet'),
    M('designlead', 'Design lead', 'Design system'),
    P('tokw', 'Token writer', 'sonnet'), P('typew', 'Type writer', 'sonnet'), P('iconw', 'Icon writer', 'sonnet'),
    M('andlead', 'Android lead', 'Android'),
    M('qalead', 'QA lead', 'UAT'),
    P('tester', 'Tester', 'sonnet'), P('uirev', 'UI reviewer', 'opus'), P('coderev', 'Code reviewer', 'opus'),
  ];
  const n = (id, type, extra = {}) => ({ id, type, label: '', position: { x: 0, y: 0 }, ...extra });
  const emp = (id, who) => n(id, 'employee', { employeeId: who });
  const mgr = (id, who, branches) => n(id, 'manager', { employeeId: who, branches });
  const nodes = [
    n('start', 'start'),
    n('dir', 'manager', { label: '', branches: [{ id: 'spec', name: 'Spec' }, { id: 'owner', name: 'Owner' }, { id: 'web', name: 'Web' }, { id: 'design', name: 'Design' }, { id: 'android', name: 'Android' }, { id: 'uat', name: 'UAT' }] }),
    n('end', 'end'),
    emp('specw', 'specw'),
    n('askOrder', 'ask', { label: 'Ask me', ask: { prompt: 'Order of phase 2', replies: [{ id: 'r1', label: 'Web first' }, { id: 'r2', label: 'Android first' }] } }),
    mgr('weblead', 'weblead', [{ id: 'shell', name: 'Shell' }, { id: 'panels', name: 'Panels' }, { id: 'tokens', name: 'Tokens' }]),
    emp('shelldev', 'shelldev'), emp('webrev', 'webrev'),
    n('dShell', 'decision', { label: 'Approved?', decision: { kind: 'yesno', question: 'Does the shell match the design system?', options: [], answeredBy: 'webrev' } }),
    emp('paneldev', 'paneldev'), emp('tokensdev', 'tokensdev'),
    emp('webtester', 'webtester'),
    n('dWeb', 'decision', { label: 'Approved?', decision: { kind: 'yesno', question: 'Does the web pass its tests?', options: [], answeredBy: 'webtester' } }),
    mgr('designlead', 'designlead', [{ id: 'dtok', name: 'Tokens' }, { id: 'dtype', name: 'Type' }, { id: 'dicons', name: 'Icons' }]),
    emp('tokw', 'tokw'), emp('typew', 'typew'), emp('iconw', 'iconw'),
    mgr('andlead', 'andlead', []),
    mgr('qalead', 'qalead', [{ id: 'test', name: 'Test' }, { id: 'uir', name: 'UI review' }, { id: 'code', name: 'Code review' }]),
    emp('tester', 'tester'), emp('uirev', 'uirev'), emp('coderev', 'coderev'),
  ];
  let k = 0;
  const e = (source, target, sourceHandle = 'out', extra = {}) => ({ id: 'e' + (++k), kind: 'flow', source, sourceHandle, target, requireNote: false, noteLabel: '', maxRounds: 0, ...extra });
  const edges = [
    e('start', 'dir'), e('dir', 'end', 'finish'),
    e('dir', 'specw', 'spec'), e('specw', 'dir'),
    e('dir', 'askOrder', 'owner'), e('askOrder', 'dir', 'r1'), e('askOrder', 'dir', 'r2'),
    e('dir', 'weblead', 'web'),
    e('weblead', 'shelldev', 'shell'), e('shelldev', 'webrev'), e('webrev', 'dShell'), e('dShell', 'shelldev', 'no', { maxRounds: 3 }), e('dShell', 'weblead', 'yes'),
    e('weblead', 'paneldev', 'panels'), e('paneldev', 'weblead'),
    e('weblead', 'tokensdev', 'tokens'), e('tokensdev', 'weblead'),
    e('weblead', 'webtester', 'finish'), e('webtester', 'dWeb'), e('dWeb', 'dir', 'yes'), e('dWeb', 'weblead', 'no', { maxRounds: 2 }),
    e('dir', 'designlead', 'design'),
    e('designlead', 'tokw', 'dtok'), e('tokw', 'designlead'), e('designlead', 'typew', 'dtype'), e('typew', 'designlead'), e('designlead', 'iconw', 'dicons'), e('iconw', 'designlead'),
    e('designlead', 'dir', 'finish'),
    e('dir', 'andlead', 'android'), e('andlead', 'dir', 'finish'),
    e('dir', 'qalead', 'uat'),
    e('qalead', 'tester', 'test'), e('tester', 'qalead'), e('qalead', 'uirev', 'uir'), e('uirev', 'qalead'), e('qalead', 'coderev', 'code'), e('coderev', 'qalead'),
    e('qalead', 'dir', 'finish'),
  ];
  return { id: 'fac_redesign', name: 'Crundi redesign', description: '', version: 3, roster, nodes, edges, settings: {} };
}

/**
 * A bigger factory, shaped like this redesign's own (the Director's run that
 * UAT tried, F23/F38): the mockup's, plus an "Owner tries it" Ask me with three
 * replies back to the Director, review loops in UAT and Android (a decision
 * whose "no" goes back up its branch and whose "yes" returns to the lead), a
 * department inside Web shell (Tokens, with its own two branches), and Web
 * shell's Finish leading on to the Web tester and Approved?. For the lane
 * checks of scripts/test-factory-flow-idle.mjs and test-factory-flow-convert.mjs.
 */
export function big() {
  const f = redesign();
  f.id = 'fac_big'; f.name = 'Crundi redesign (Director)';
  const P = (id, name, model, extra = {}) => ({ id, name, persona: name + '.', model, effort: '', memory: 'fresh', ...extra });
  f.roster.push(
    P('andw', 'Android developer', 'sonnet'), P('andrev', 'Android reviewer', 'opus'), P('andw2', 'Android developer 2', 'sonnet'),
    P('tokl', 'Tokens lead', 'opus', { role: 'manager', department: 'Tokens', memory: 'keep' }), P('tokc', 'Colour writer', 'sonnet'), P('toks', 'Spacing writer', 'sonnet'),
    P('owner', 'Owner tries it', 'opus'),
  );
  const n = (id, type, extra = {}) => ({ id, type, label: '', position: { x: 0, y: 0 }, ...extra });
  const yesno = (id, q, by) => n(id, 'decision', { label: 'Approved?', decision: { kind: 'yesno', question: q, options: [], answeredBy: by } });
  // The Owner branch: Owner tries it (an Ask me) with three replies, each back to the Director.
  const ask = f.nodes.find(x => x.id === 'askOrder');
  ask.label = 'Owner tries it';
  ask.ask = { prompt: 'Try the build and say how it went', replies: [{ id: 'ok', label: 'Ship it' }, { id: 'fix', label: 'Fix these' }, { id: 'stop', label: 'Stop here' }] };
  // Android: two branches, one with a review loop.
  const and = f.nodes.find(x => x.id === 'andlead');
  and.branches = [{ id: 'aphone', name: 'Phone' }, { id: 'atab', name: 'Tablet' }];
  f.nodes.push(n('andw', 'employee', { employeeId: 'andw' }), n('andrev', 'employee', { employeeId: 'andrev' }), yesno('dAnd', 'Does the phone match the web?', 'andrev'), n('andw2', 'employee', { employeeId: 'andw2' }));
  // UAT: each review a decision of its own, its "no" back to the tester.
  f.nodes.push(yesno('dUi', 'Does the UI match the mockup?', 'uirev'), yesno('dCode', 'Is the code sound?', 'coderev'));
  // Web shell's Tokens branch becomes a department of its own.
  const web = f.nodes.find(x => x.id === 'weblead');
  f.nodes.push(n('tokl', 'manager', { employeeId: 'tokl', branches: [{ id: 'tcol', name: 'Colour' }, { id: 'tsp', name: 'Spacing' }] }), n('tokc', 'employee', { employeeId: 'tokc' }), n('toks', 'employee', { employeeId: 'toks' }));
  let k = 100;
  const e = (source, target, sourceHandle = 'out', extra = {}) => ({ id: 'b' + (++k), kind: 'flow', source, sourceHandle, target, requireNote: false, noteLabel: '', maxRounds: 0, ...extra });
  const drop = (pred) => { f.edges = f.edges.filter(x => !pred(x)); };
  drop(x => x.source === 'askOrder');
  drop(x => x.source === 'andlead' && x.sourceHandle === 'finish');
  drop(x => (x.source === 'qalead' && x.target === 'uirev') || (x.source === 'uirev') || (x.source === 'qalead' && x.target === 'coderev') || x.source === 'coderev');
  drop(x => x.source === 'weblead' && x.sourceHandle === 'tokens');
  drop(x => x.source === 'tokensdev');
  f.nodes = f.nodes.filter(x => x.id !== 'tokensdev');
  f.roster = f.roster.filter(x => x.id !== 'tokensdev');
  web.branches = web.branches.map(b => (b.id === 'tokens' ? { ...b, name: 'Tokens' } : b));
  f.edges.push(
    e('askOrder', 'dir', 'ok'), e('askOrder', 'dir', 'fix'), e('askOrder', 'dir', 'stop'),
    e('andlead', 'andw', 'aphone'), e('andw', 'andrev'), e('andrev', 'dAnd'), e('dAnd', 'andw', 'no', { maxRounds: 3 }), e('dAnd', 'andlead', 'yes'),
    e('andlead', 'andw2', 'atab'), e('andw2', 'andlead'), e('andlead', 'dir', 'finish'),
    e('qalead', 'uirev', 'uir'), e('uirev', 'dUi'), e('dUi', 'uirev', 'no', { maxRounds: 2 }), e('dUi', 'qalead', 'yes'),
    e('qalead', 'coderev', 'code'), e('coderev', 'dCode'), e('dCode', 'coderev', 'no', { maxRounds: 2 }), e('dCode', 'qalead', 'yes'),
    e('weblead', 'tokl', 'tokens'), e('tokl', 'tokc', 'tcol'), e('tokc', 'tokl'), e('tokl', 'toks', 'tsp'), e('toks', 'tokl'), e('tokl', 'weblead', 'finish'),
  );
  return f;
}

/** The design's example with a third level: a Backend chief with two branches inside the Backend branch. */
export function threeLevels() {
  const f = branched();
  f.roster.push({ id: 'chief', name: 'Backend chief', persona: 'Runs backend.', role: 'manager', department: 'Backend' }, { id: 'db', name: 'DB agent', persona: 'DB.' }, { id: 'cache', name: 'Cache agent', persona: 'Cache.' });
  f.nodes.push({ id: 'chief', type: 'manager', employeeId: 'chief', label: 'Backend chief', branches: [{ id: 'store', name: 'Storage' }, { id: 'fast', name: 'Speed' }] }, { id: 'db', type: 'employee', employeeId: 'db', label: 'DB agent' }, { id: 'cache', type: 'employee', employeeId: 'cache', label: 'Cache agent' });
  f.edges.find(e => e.id === 'eSync').target = 'chief';
  f.edges = f.edges.filter(e => e.id !== 'eSyncJ');
  f.nodes = f.nodes.filter(n => n.id !== 'sync'); f.roster = f.roster.filter(p => p.id !== 'sync');
  f.edges.push({ id: 'eStore', source: 'chief', sourceHandle: 'store', target: 'db' }, { id: 'eDbBack', source: 'db', target: 'chief' }, { id: 'eFast', source: 'chief', sourceHandle: 'fast', target: 'cache' }, { id: 'eCacheBack', source: 'cache', target: 'chief' }, { id: 'eChiefFin', source: 'chief', sourceHandle: 'finish', target: 'jParts' });
  return f;
}

/**
 * Every factory the layout is held to (F23, F38, F217): the design's example, the mockup's, the big one, Finish
 * onward, three levels, the templates, and the real ones kept in ./factories/*.json (this run's own definition,
 * exported from the server), plus any named in FLOW_LAYOUT_EXTRA (paths, ':' between them). [[name, factory]].
 */
export function layoutExamples() {
  const here = dirname(fileURLToPath(import.meta.url));
  const read = (p) => { const j = JSON.parse(readFileSync(p, 'utf8')); return j.definition || j.factory || j; };
  const dir = join(here, 'factories');
  const kept = existsSync(dir) ? readdirSync(dir).filter(x => x.endsWith('.json')).map(x => [x.replace(/\.json$/, ''), read(join(dir, x))]) : [];
  const extra = (process.env.FLOW_LAYOUT_EXTRA || '').split(delimiter).filter(Boolean).map(p => ['extra ' + p, read(p)]);
  return [
    ['the example', branched()], ['the mockup\'s factory', redesign()], ['the big factory', big()],
    ['Finish onward', read(join(here, '..', 'factory-finish-onward.json'))], ['three levels', threeLevels()],
    ...factoryTemplates().map(t => ['template ' + t.name, t]), ...kept, ...extra,
  ];
}
