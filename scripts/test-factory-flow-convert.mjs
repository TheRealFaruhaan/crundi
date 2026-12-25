#!/usr/bin/env node
/**
 * test-factory-flow-convert.mjs — the web editor's own logic
 * (tools/factory-flow/src/convert.js is plain JS, so node runs it as it is):
 * departments and their frames, making and unmaking a manager, who may sit
 * on a manager's node, the model list, a branch's state in words and the
 * timeline's branch lines. Also the two things the editor leans on in the
 * model: the layout that leaves room for every frame, and the names the
 * validator uses.
 *
 * Covers: every person of the design's example made a manager, by the Team
 * switch and by the step's button (the same result, the editor's drawing
 * never fails, no two departments are each other's parent, frames nest); a
 * factory saved in the shape that used to crash the editor opens; a
 * three-level nest; no step of another department touches a frame, for the
 * example, the nest, and after Tidy on a scrambled drawing; switching off
 * refused while branches or steps remain; a saved model that is not listed.
 *
 * Run: node scripts/test-factory-flow-convert.mjs
 */

import { fileURLToPath } from 'node:url';
import * as C from '../tools/factory-flow/src/convert.js';
import * as E from '../src/factory-engine.js';
import { validateFactory, normalizeFactory, layoutFactory, layoutWidthOf, genId, branchesOf, branchTree } from '../src/factory-model.js';
import { stepMessage } from '../src/factory-prompts.js';
import { standard, branched } from './factory-fixtures.mjs';

let failed = 0;
const ok = (c, l, why = "") => { console.log((c ? "PASS  " : "FAIL  ") + l + (c || !why ? "" : "\n      " + why)); if (!c) failed++; };
const clone = (o) => JSON.parse(JSON.stringify(o));
const example = () => layoutFactory(branched());
const draw = (f) => C.toFlow(f, { validation: validateFactory(f), selection: null, run: null, readOnly: false });
// A step's room as the canvas draws it before it is measured (convert.js NODE_W, NODE_H).
const W = 200, H = 56;

/** No two departments each other's parent, every parent walk ends, and each inner frame lies inside its outer one. */
function sound(f) {
  const deps = C.departments(f);
  for (const d of deps.values()) {
    const seen = new Set();
    for (let x = d; x; x = deps.get(x.parent)) { if (seen.has(x.id)) return 'a department is its own ancestor: ' + d.id; seen.add(x.id); }
    if (d.parent && !deps.get(d.parent)) return 'a parent that is no department';
  }
  const flow = draw(f);
  const frames = new Map(flow.nodes.filter(n => n.type === 'frame').map(n => [n.data.managerNodeId, n]));
  for (const d of deps.values()) {
    const a = frames.get(d.id), b = d.parent && frames.get(d.parent);
    if (a && b && !(a.position.x >= b.position.x && a.position.y >= b.position.y && a.position.x + a.width <= b.position.x + b.width && a.position.y + a.height <= b.position.y + b.height)) return `the frame of ${d.id} is not inside the frame of ${d.parent}`;
  }
  return '';
}

/** The frames the Director's Finish line to End would cross: the whole box round the two nodes is looked at. */
function crossed(f) {
  const dir = f.nodes.find(n => n.type === 'manager' && !n.employeeId), end = f.nodes.find(n => n.type === 'end');
  const x0 = Math.min(dir.position.x, end.position.x), x1 = Math.max(dir.position.x, end.position.x) + W;
  const y0 = Math.min(dir.position.y, end.position.y), y1 = Math.max(dir.position.y, end.position.y) + H;
  return draw(f).nodes.filter(n => n.type === 'frame' && n.position.x < x1 && n.position.x + n.width > x0 && n.position.y < y1 && n.position.y + n.height > y0).map(n => n.data.title);
}

/** Frames that overlap without one holding the other (siblings, or a frame and a stranger): [] when none do. */
function overlaps(f) {
  const flow = draw(f);
  const fr = flow.nodes.filter(n => n.type === 'frame' || n.type === 'dept').map(n => ({ t: n.data.title, x: n.position.x, y: n.position.y, w: n.width || C.CLOSED_W, h: n.height || C.CLOSED_H }));
  const inside = (a, b) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;
  const out = [];
  for (let i = 0; i < fr.length; i++) for (let j = i + 1; j < fr.length; j++) {
    const a = fr[i], b = fr[j];
    const hit = a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
    if (hit && !inside(a, b) && !inside(b, a)) out.push(a.t + ' and ' + b.t);
  }
  return out;
}

/** The steps of other departments (and of none) that touch a frame: [] when every frame holds only its own. */
function intruders(f) {
  const deps = C.departments(f);
  const flow = draw(f);
  const out = [];
  for (const fr of flow.nodes.filter(n => n.type === 'frame')) {
    const d = deps.get(fr.data.managerNodeId);
    for (const n of f.nodes) {
      if (d.members.has(n.id)) continue;
      const hit = n.position.x < fr.position.x + fr.width && n.position.x + W > fr.position.x && n.position.y < fr.position.y + fr.height && n.position.y + H > fr.position.y;
      if (hit) out.push(n.id + ' in ' + fr.data.title);
    }
  }
  return out;
}

// ─── The example as it is ───
{
  const f = example();
  const deps = C.departments(f);
  ok(deps.size === 1 && [...deps.get('lead').members].sort().join() === 'api,dParts,data,jParts,lead,sync,uia,uir' && deps.get('lead').parent === '', 'departments: the Mobile lead\'s department holds its own node and the steps of its branches, nothing of Web');
  ok(sound(f) === '' && draw(f).nodes.filter(n => n.type === 'frame').length === 1, 'frames: one frame, for the one department');
  ok(C.frameTitle(f.roster.find(p => p.id === 'lead')) === 'Mobile · Mobile lead' && draw(f).nodes.find(n => n.type === 'frame').data.title === 'Mobile · Mobile lead', 'frames: titled with the department\'s name and its manager');
  ok(C.frameTitle({ id: 'x', name: 'Planner', department: 'Planner' }) === 'Planner' && C.frameTitle({ id: 'x', name: 'Planner', department: '' }) === 'Planner' && C.frameTitle({ id: 'x', name: 'Planner', department: 'planner' }) === 'planner', 'frames: once, when the two are the same word');
  ok(intruders(f).length === 0, 'frames: no step of another department touches the frame' + (intruders(f).length ? ': ' + intruders(f).join(', ') : ''));
  // Phase 7a (the approved mockup's #editor, over F64's column): the Result stands beside the Director, on its row, Start above it.
  const dir = f.nodes.find(n => n.id === 'dir'), end = f.nodes.find(n => n.id === 'end'), start = f.nodes.find(n => n.id === 'start');
  ok(end.position.y === dir.position.y && end.position.x < dir.position.x && start.position.x === dir.position.x && start.position.y < dir.position.y && crossed(f).length === 0, 'layout: the Result beside the Director on its row, Start above it, the Finish line between them crossing no frame' + (crossed(f).length ? ': through ' + crossed(f).join(', ') : ''));
}

// ─── Every person made a manager, by both routes ───
{
  const people = branched().roster.filter(p => p.id !== 'manager' && p.role !== 'manager').map(p => p.id);
  let crashes = [], unsound = [], differ = [], still = [];
  for (const id of people) {
    const viaTeam = example(); C.makeManager(viaTeam, id, genId);
    const viaStep = example(); C.makeManager(viaStep, id, genId, viaStep.nodes.find(n => n.employeeId === id).id);
    for (const [route, f] of [['Team switch', viaTeam], ['step button', viaStep]]) {
      try { draw(f); const why = sound(f); if (why) unsound.push(`${route} on ${id}: ${why}`); } catch (e) { crashes.push(`${route} on ${id}: ${e.message}`); }
      const p = f.roster.find(x => x.id === id), n = f.nodes.find(x => x.employeeId === id);
      if (!(p.role === 'manager' && p.department === p.name && p.memory === 'keep' && n.type === 'manager')) still.push(`${route} on ${id}`);
    }
    if (JSON.stringify(viaTeam) !== JSON.stringify(viaStep)) differ.push(id);
  }
  ok(people.length === 7 && crashes.length === 0, `make a manager: the editor draws the factory after any of the ${people.length} people is made a manager, by either route` + (crashes.length ? ': ' + crashes.join('; ') : ''));
  ok(unsound.length === 0, 'make a manager: no two departments are each other\'s parent, and frames nest' + (unsound.length ? ': ' + unsound.join('; ') : ''));
  ok(differ.length === 0, 'make a manager: the Team switch and the step\'s button give the same factory' + (differ.length ? ': differ for ' + differ.join(', ') : ''));
  ok(still.length === 0, 'make a manager: role, department named after them, Memory keep, and their step is their manager node');
  // The UI reviewer handed straight on to the Mobile lead: as a manager it finishes to it.
  const f = example(); C.makeManager(f, 'uir', genId, 'uir');
  ok(f.edges.find(e => e.id === 'eUiBack').sourceHandle === 'finish' && validateFactory(f).ok, 'make a manager: a step that handed straight on to a manager now finishes to it, and the factory is valid');
  // A person inside the Backend branch (rule 10), and a department drawn inside a department.
  const g = example(); C.makeManager(g, 'uia', genId, 'uia');
  const deps = C.departments(g);
  ok(deps.get('uia').parent === 'lead' && deps.get('lead').parent === '' && deps.get('lead').members.has('uia'), 'make a manager: someone inside a manager\'s department becomes a department inside it, never around it');
  // F171: membership is the server's branchTree. The UI agent made a manager keeps its plain way out to the UI
  // reviewer: the reviewer is in the UI agent's one branch ("out"), so a member of its department and of the Mobile lead's.
  {
    const t = branchTree(g);
    ok(t.nodeBranch.get('uir')?.home === 'uia' && deps.get('uia').own.has('uir') && deps.get('uia').members.has('uir') && deps.get('lead').members.has('uir') && C.homeOf(deps, 'uir') === 'uia',
      'F171: the UI agent made a manager: the UI reviewer after it is in its department and so in the Mobile lead\'s, as the server\'s branchTree has it');
  }
  // The shape an earlier editor saved (the step made a manager node, its wiring untouched): it opens.
  const broken = example();
  for (const id of ['uia', 'uir', 'api']) { broken.nodes.find(n => n.id === id).type = 'manager'; broken.roster.find(p => p.id === id).role = 'manager'; }
  let opened = ''; try { draw(normalizeFactory(broken)); opened = sound(normalizeFactory(broken)); } catch (e) { opened = e.message; }
  ok(opened === '', 'make a manager: a factory saved in the shape that used to crash the editor opens' + (opened ? ': ' + opened : ''));
  // Two managers wired at each other, and one wired into the manager above it: still no cycle.
  const odd = example(); C.makeManager(odd, 'uia', genId, 'uia'); odd.nodes.find(n => n.id === 'uia').branches = [{ id: 'b1', name: 'Loop' }]; odd.edges.push({ id: 'x1', kind: 'flow', source: 'uia', sourceHandle: 'b1', target: 'lead', requireNote: false, noteLabel: '', maxRounds: 0 });
  let oddWhy = ''; try { draw(odd); oddWhy = sound(odd); } catch (e) { oddWhy = e.message; }
  ok(oddWhy === '', 'departments: a branch wired into the manager above it does not turn the two round' + (oddWhy ? ': ' + oddWhy : ''));
}

// ─── Three levels, and room for every frame ───
function threeLevels() {
  const f = branched();
  f.roster.push({ id: 'chief', name: 'Backend chief', persona: 'Runs backend.', role: 'manager', department: 'Backend' }, { id: 'db', name: 'DB agent', persona: 'DB.' }, { id: 'cache', name: 'Cache agent', persona: 'Cache.' });
  f.nodes.push({ id: 'chief', type: 'manager', employeeId: 'chief', label: 'Backend chief', branches: [{ id: 'store', name: 'Storage' }, { id: 'fast', name: 'Speed' }] }, { id: 'db', type: 'employee', employeeId: 'db', label: 'DB agent' }, { id: 'cache', type: 'employee', employeeId: 'cache', label: 'Cache agent' });
  // Sync's place in the Backend branch is taken by a department of its own.
  f.edges.find(e => e.id === 'eSync').target = 'chief';
  f.edges = f.edges.filter(e => e.id !== 'eSyncJ');
  f.nodes = f.nodes.filter(n => n.id !== 'sync'); f.roster = f.roster.filter(p => p.id !== 'sync');
  f.edges.push({ id: 'eStore', source: 'chief', sourceHandle: 'store', target: 'db' }, { id: 'eDbBack', source: 'db', target: 'chief' }, { id: 'eFast', source: 'chief', sourceHandle: 'fast', target: 'cache' }, { id: 'eCacheBack', source: 'cache', target: 'chief' }, { id: 'eChiefFin', source: 'chief', sourceHandle: 'finish', target: 'jParts' });
  return f;
}
{
  const raw = threeLevels();
  ok(raw.nodes.every(n => !n.position) , 'three levels: written as text, without positions');
  const f = layoutFactory(raw);
  const deps = C.departments(f);
  ok(deps.get('chief').parent === 'lead' && deps.get('chief').depth === 1 && deps.get('lead').members.has('db') && sound(f) === '', 'three levels: the Backend chief\'s department nests inside the Mobile lead\'s');
  ok(intruders(f).length === 0, 'three levels: laid out by the server, no step of another department (nor End, nor Web) touches a frame' + (intruders(f).length ? ': ' + intruders(f).join(', ') : ''));
  ok(new Set(f.nodes.map(n => n.position.x + ',' + n.position.y)).size === f.nodes.length, 'three levels: no two steps on one spot');
  ok(crossed(f).length === 0, 'three levels: the Director\'s Finish line to End crosses no frame' + (crossed(f).length ? ': through ' + crossed(f).join(', ') : ''));
  // Tidy the layout (the editor uses the same layout when there are departments), from a scrambled drawing.
  const messy = clone(f); messy.nodes.forEach((n, i) => { n.position = { x: (i * 97) % 400, y: (i * 53) % 300 }; });
  const tidy = clone(messy); const at = new Map(layoutFactory(messy).nodes.map(n => [n.id, n.position])); tidy.nodes.forEach(n => { n.position = at.get(n.id); });
  ok(intruders(messy).length > 0 && intruders(tidy).length === 0 && sound(tidy) === '', 'tidy: a scrambled drawing has steps inside foreign frames; after Tidy none');
  ok(crossed(tidy).length === 0, 'tidy: and the Director\'s Finish line to End crosses no frame');
  // A department drawn by hand beside the example (a third one), then Tidy.
  const third = example(); C.makeManager(third, 'wa', genId, 'wa'); third.nodes.find(n => n.id === 'wa').branches = [{ id: 'b_w', name: 'Site' }];
  third.edges.find(e => e.source === 'wa' && e.sourceHandle === 'out').sourceHandle = 'b_w';
  third.edges.find(e => e.id === 'eWebBack').target = 'wa'; third.edges.find(e => e.id === 'eWebNo').target = 'wr';
  third.edges.push({ id: 'eWaFin', kind: 'flow', source: 'wa', sourceHandle: 'finish', target: 'dir', requireNote: false, noteLabel: '', maxRounds: 0 });
  const t3 = clone(third); const at3 = new Map(layoutFactory(third).nodes.map(n => [n.id, n.position])); t3.nodes.forEach(n => { n.position = at3.get(n.id); });
  ok(C.departments(t3).size === 2 && intruders(t3).length === 0, 'tidy: two departments side by side, each frame holds only its own steps' + (intruders(t3).length ? ': ' + intruders(t3).join(', ') : ''));
  const ys = ['lead', 'wa'].map(id => t3.nodes.find(n => n.id === id).position.y);
  ok(crossed(t3).length === 0 && overlaps(t3).length === 0 && ys[0] !== ys[1], 'tidy: the two departments one under the other in the left column, no frames overlapping, the Director\'s Finish line to End clear of both' + (overlaps(t3).length ? ': ' + overlaps(t3).join(', ') : ''));
  const flat = layoutFactory(standard());
  ok(C.departments(flat).size === 0 && draw(flat).nodes.every(n => n.type !== 'frame'), 'frames: a factory without managers has none');
}

// ─── Switching the role off ───
{
  const f = example();
  ok(/Remove its branches first/.test(C.cannotUnmanage(f, 'lead')) && /2 branches/.test(C.cannotUnmanage(f, 'lead')), 'switch off: refused while the node has branches, with the reason');
  // A manager without branches whose frame still holds steps (the Web agent made a manager from its step).
  const g = example(); C.makeManager(g, 'wa', genId, 'wa');
  g.edges.find(e => e.id === 'eWebNo').target = 'wa';
  const held = C.departments(g).get('wa').own;
  ok(held.size === 2 && /still holds 2 steps/.test(C.cannotUnmanage(g, 'wa')), 'switch off: refused while its frame still holds steps, saying how many');
  // With nothing left in its frame it can go back to being a step.
  const h = example(); C.makeManager(h, 'uir', genId, 'uir');
  ok(C.cannotUnmanage(h, 'uir') === '', 'switch off: allowed when the department holds neither branches nor steps');
  C.unmakeManager(h, 'uir');
  ok(JSON.stringify(h) === JSON.stringify(example()), 'switch off: the factory is exactly as it was before the switch');
  ok(C.cannotUnmanage(f, 'api') === '', 'switch off: nothing to refuse for someone who is no manager');
}

// ─── Deleting a manager's node (F63); the dry run's picks (F62); opening again after an error (F61) ───
{
  const f = example();
  ok(/Mobile lead's node cannot be deleted yet/.test(C.cannotDeleteNode(f, 'lead')) && /Remove its branches first/.test(C.cannotDeleteNode(f, 'lead')), 'delete: a manager\'s node that still has branches is refused, with the reason');
  const g = example(); C.makeManager(g, 'wa', genId, 'wa'); g.edges.find(e => e.id === 'eWebNo').target = 'wa';
  ok(/still holds 2 steps/.test(C.cannotDeleteNode(g, 'wa')), 'delete: and one whose department still holds steps');
  const h = example(); C.makeManager(h, 'uir', genId, 'uir');
  ok(C.cannotDeleteNode(h, 'uir') === '' && C.cannotDeleteNode(f, 'api') === '' && C.cannotDeleteNode(f, 'dParts') === '' && C.cannotDeleteNode(f, 'nope') === '', 'delete: a manager\'s node with an empty department, and every ordinary node, may go');

  let picks = {};
  picks = C.togglePick(picks, 't1', 'b1');
  picks = C.togglePick(picks, 't2', 'b1');
  picks = C.togglePick(picks, 't1', 'b2');
  const list = [{ id: 'b1', out: false }, { id: 'b2', out: false }];
  ok(C.picksFor(picks, 't1', list).join() === 'b1,b2' && C.picksFor(picks, 't2', list).join() === 'b1', 'dry run: two managers whose branches share an id keep their own picks');
  picks = C.togglePick(picks, 't1', 'b1');
  ok(C.picksFor(picks, 't1', list).join() === 'b2' && C.picksFor(picks, 't2', list).join() === 'b1' && C.picksFor(picks, 't3', list).length === 0, 'dry run: unpicking for one leaves the other\'s pick');
  ok(C.picksFor(picks, 't2', [{ id: 'b1', out: true }]).length === 0, 'dry run: a branch that is out meanwhile is not sent');
}
{
  const asked = [];
  const api = (answer) => async (url) => { asked.push(url); return { json: async () => answer }; };
  const fresh = await C.reopenFactory(api({ ok: true, factory: { id: 'f1', version: 7 }, validation: { ok: true } }), 'f 1');
  ok(fresh.ok && fresh.initial.factory.version === 7 && asked[0] === '/api/factories/get?id=f%201', 'open again: the factory is fetched afresh, as it is saved now (its version with it)');
  const gone = await C.reopenFactory(api({ ok: false, error: 'Factory not found' }), 'f1');
  const down = await C.reopenFactory(async () => { throw new Error('offline'); }, 'f1');
  ok(!gone.ok && gone.error === 'Factory not found' && !down.ok && /offline/.test(down.error), 'open again: a factory that cannot be fetched says why, and nothing is opened');
}

// ─── The Delete key: a refused node keeps its connections (F66) ───
{
  const f = example();
  const on = (id) => f.edges.filter(e => e.source === id || e.target === id).map(e => e.id);
  // React Flow asks for the selected node and every connection on it.
  let a = C.allowedDeletion(f, ['lead'], on('lead'));
  ok(a.nodes.length === 0 && a.edges.length === 0 && /Mobile lead's node cannot be deleted yet/.test(a.why) && on('lead').length === 6, 'delete key: a manager\'s node that may not go keeps all six of its connections, and the reason is given');
  // A selection of several: the rest goes, the refused node and everything on it stays.
  a = C.allowedDeletion(f, ['lead', 'wa', 'uir'], [...new Set([...on('lead'), ...on('wa'), ...on('uir')])]);
  ok(a.nodes.sort().join() === 'uir,wa' && !a.edges.some(id => on('lead').includes(id)) && on('wa').every(id => a.edges.includes(id)) && a.edges.includes('eUiRev') && !a.edges.includes('eUiBack') && !!a.why,
    'delete key: in a selection of several, the other steps go with their connections; the refused node keeps its own, also the one to a step that goes');
  // A connection the person selected themselves goes, also on that node.
  a = C.allowedDeletion(f, ['lead'], on('lead'), ['eUi']);
  ok(a.edges.join() === 'eUi' && a.nodes.length === 0, 'delete key: a connection selected by itself is still removed');
  a = C.allowedDeletion(f, ['wa'], on('wa'));
  ok(a.nodes.join() === 'wa' && a.edges.length === on('wa').length && a.why === '', 'delete key: an ordinary step goes with its connections, as before');
  const src = (await import('node:fs')).readFileSync(new URL('../tools/factory-flow/src/Editor.jsx', import.meta.url), 'utf8');
  ok(/onBeforeDelete=\{onBeforeDelete\}/.test(src) && /const a = allowedDeletion\(fRef\.current, ns\.map\(n => n\.id\), es\.map\(e => e\.id\), es\.filter\(e => e\.selected\)\.map\(e => e\.id\)\);/.test(src), 'delete key: the editor asks this before React Flow removes anything');
  // The palette does not offer a manager who already has its node.
  ok(!C.palettePeople(f).some(p => p.id === 'lead') && C.palettePeople(f).some(p => p.id === 'api') && !C.palettePeople(f).some(p => p.id === 'manager'), 'palette: a manager who already has a node is not offered again');
  const g = example(); g.nodes = g.nodes.filter(n => n.id !== 'lead'); g.edges = g.edges.filter(e => e.source !== 'lead' && e.target !== 'lead');
  ok(C.palettePeople(g).some(p => p.id === 'lead'), 'palette: without a node, the manager is offered (to place its node)');
}

// ─── Auto-compact's list (3.3.5, O10): the server's sizes up to the model's window, the person's own kept ───
{
  const sizes = [200000, 300000, 400000, 600000, 800000, 1000000];
  const windows = { opus: 1000000, haiku: 200000, 'claude-sonnet-4-5': 200000 };
  ok(C.modelWindow(windows, 'haiku') === 200000 && C.modelWindow(windows, 'claude-opus-4-1') === 1000000 && C.modelWindow(windows, 'claude-sonnet-4-5') === 200000 && C.modelWindow(windows, 'mystery') === 0 && C.modelWindow(null, 'opus') === 0,
    'auto-compact: a model\'s window by its id, else by the family its id names, else unknown (0)');
  ok(JSON.stringify(C.compactSizes(sizes, windows, 'haiku', null)) === '[200000]' && C.compactSizes(sizes, windows, 'opus', null).length === 6 && C.compactSizes(sizes, windows, 'mystery', null).length === 6,
    'auto-compact: the list stops at the model\'s window; all of it when the window is unknown');
  ok(JSON.stringify(C.compactSizes(sizes, windows, 'haiku', 600000)) === '[200000,600000]' && JSON.stringify(C.compactSizes(sizes, {}, '', 250000).slice(0, 3)) === '[200000,250000,300000]',
    'auto-compact: the person\'s own size stays offered, in order, even past the window');
  ok(JSON.stringify(C.compactSizes(null, null, '', null)) === JSON.stringify(C.AUTOCOMPACT_DEFAULT) && JSON.stringify(C.compactSizes([300000, 'x', 1.5, 200000], {}, '', null)) === '[200000,300000]',
    'auto-compact: an older server (no list) gets the default sizes; anything not a whole number is dropped');
}

// ─── The timeline names who decided a permission request (F80); one Delete is one undo entry (F87) ───
{
  const who = (id) => ({ lead: 'Mobile lead', manager: 'Director' }[id] || id);
  const ev = (o) => ({ type: 'perm-decided', employee: 'API agent', toolName: 'Bash', input: { command: 'curl example.com' }, ...o });
  ok(C.permLine(ev({ decision: 'allowed', by: 'manager', decider: 'lead', reason: 'needed' }), who).main === 'API agent: Bash allowed by Mobile lead', 'timeline: a request decided by a department\'s manager names that manager');
  ok(C.permLine(ev({ decision: 'denied', by: 'manager', reason: 'no' }), who).main === 'API agent: Bash denied by the Director' && C.permLine(ev({ decision: 'denied', by: 'manager' }), who).k === 'escalate', 'timeline: one decided by the Director says so, as before');
  ok(C.permLine(ev({ decision: 'escalated', by: 'manager', decider: 'lead' }), who).main === 'API agent: Bash passed up by Mobile lead', 'timeline: a manager passing one up is named');
  ok(C.permLine(ev({ decision: 'escalated', by: 'gatekeeper' }), who).main === 'API agent: Bash passed on by the Gatekeeper' && !/Director/.test(C.permLine(ev({ decision: 'escalated', by: 'gatekeeper' }), who).main), 'timeline: a Gatekeeper pass-on says "passed on", not "to the Director" (it may go to a department\'s manager)');
  ok(C.permLine(ev({ decision: 'allowed', by: 'gatekeeper' }), who).main === 'API agent: Bash allowed by the Gatekeeper' && C.permLine(ev({ decision: 'denied', by: 'deny-list' }), who).main === 'API agent: Bash denied (never allowed)' && C.permLine(ev({ decision: 'allowed', by: 'rule' }), who) === null && C.permLine(ev({ decision: 'allowed', by: 'manager' }), who).sub === 'curl example.com',
    'timeline: the Gatekeeper, the deny list, a rule (no line) and the second line are as before');
  const fs = await import('node:fs');
  ok(/case 'perm-decided': return permLine\(ev, who\);/.test(fs.readFileSync(new URL('../tools/factory-flow/src/Viewer.jsx', import.meta.url), 'utf8')), 'timeline: the run view uses it');
  const ed = fs.readFileSync(new URL('../tools/factory-flow/src/Editor.jsx', import.meta.url), 'utf8');
  ok(/delKey\.current = 'delete:' \+ Date\.now\(\);/.test(ed) && (ed.match(/\}, delKey\.current\);/g) || []).length === 2 && /const coalesce = key && last\.current\.key === key && now - last\.current\.at < 1500;/.test(ed),
    'undo: the two changes of one Delete press (connections, then the node) carry that press\'s key, so they are one undo entry');
}

// ─── Who may sit on a manager's node; the model list ───
{
  const f = example(); C.makeManager(f, 'wa', genId, 'wa');
  const lead = f.nodes.find(n => n.id === 'lead');
  const names = C.managerChoices(f, lead).map(p => p.id);
  ok(names.includes('lead') && !names.includes('wa') && !names.includes('manager') && names.includes('api'), 'who manages here: the one already there and everyone free; not the Director, not someone who has a manager node already');
  const m = C.modelOptions('');
  ok(m[0].value === '' && m.some(o => o.value === 'fable' && o.label === 'Fable') && m.length === 5, 'models: Fable is in the list');
  const saved = C.modelOptions('claude-next-9');
  ok(saved.length === 6 && saved.at(-1).value === 'claude-next-9' && C.modelOptions('fable').length === 5 && C.modelOptions('haiku', { blank: false }).length === 4, 'models: a saved model that is not listed is shown and kept; a listed one is not doubled');
}

// ─── A branch's state in words; the timeline's branch lines ───
{
  ok(C.branchStateText({ out: true, round: 2, at: 'API agent' }) === 'out, round 2 · at API agent' && C.branchStateText({ round: 1, stopped: true }) === 'stopped in round 1' && C.branchStateText({ round: 3, escalated: true }) === 'escalated in round 3'
    && C.branchStateText({ round: 1 }) === 'back (1 round)' && C.branchStateText({ round: 2 }) === 'back (2 rounds)' && C.branchStateText({ round: 0 }) === 'not sent', 'branch state: out, stopped, escalated, back and not sent each read as what they are');
  const f = normalizeFactory(branched());
  const tok = (run, who) => E.tokensFor(run, who)[0];
  const rec = (state, pending = []) => ({ state, run: { pending } });
  let r0 = E.start(E.createRun({ id: 't', project: 'p', factory: branched(), task: 't', v: 2 })).run;
  let r1 = E.handoff(r0, tok(r0, 'manager').id, { summary: 'go', send: [{ branch: 'mobile', message: 'Build the app' }, { branch: 'web' }] }).run;
  let L = C.branchLines({ type: 'handoff' }, rec(r0), rec(r1), f).lines;
  ok(L.length === 2 && L[0].main === 'Director sent Mobile out (round 1)' && L[0].sub === 'Build the app' && L[1].main === 'Director sent Web out (round 1)', 'timeline: a branch going out: who sent it, which, its round and the message');
  let r2 = E.handoff(r1, tok(r1, 'lead').id, { summary: 'ui', send: ['ui'] }).run;
  let r3 = E.handoff(r2, tok(r2, 'uia').id, { summary: 'a' }).run;
  let r4 = E.handoff(r3, tok(r3, 'uir').id, { summary: 'b' }).run;
  L = C.branchLines({ type: 'handoff' }, rec(r3), rec(r4), f).lines;
  ok(L.length === 1 && L[0].main === 'UI came back to Mobile lead (round 1)' && L[0].sub === 'Handed back by UI reviewer', 'timeline: a branch coming back: to whom, and who handed it back');
  // F60: a branch that ends in a Join names the Join, never "The branches".
  {
    let j = E.handoff(r1, tok(r1, 'lead').id, { summary: 'backend', send: ['backend'], answers: { dParts: ['api', 'data'] } }).run;
    j = E.handoff(j, tok(j, 'api').id, { summary: 'a' }).run;
    const j2 = E.handoff(j, tok(j, 'data').id, { summary: 'd' }).run;
    const back = j2.history.find(h => h.type === 'branch-back');
    const JL = C.branchLines({ type: 'handoff' }, rec(j), rec(j2), f).lines;
    ok(back.after === 'Parts done' && !('from' in back) && JL[0].main === 'Backend came back to Mobile lead (round 1)' && JL[0].sub === 'After Parts done' && !/The branches/.test(JSON.stringify(JL)), 'timeline: a branch that ends in a Join says "After Parts done", not "Handed back by The branches"');
    const uiBack = r4.history.find(h => h.type === 'branch-back');
    ok(uiBack.from === 'UI reviewer' && !('after' in uiBack), 'timeline: a person who hands a branch back is named; no "after" then');
  }
  const x = E.handoff(r4, tok(r4, 'lead').id, { summary: 'again', send: ['ui'] });
  const esc = E.escalate(x.run, tok(x.run, 'uia').id, 'The loop reached its limit');
  let B = C.branchLines({ type: 'escalate', reason: 'The loop reached its limit' }, rec(x.run), rec(esc.run), f);
  ok(B.lines.length === 1 && B.lines[0].main === 'UI escalated to Mobile lead in round 2' && /reached its limit/.test(B.lines[0].sub) && B.quietEscalate === true, 'timeline: an escalation raised by Crundi names who it went to (not "the Director")');
  const mergeEf = r4 && x.effects.find(e => e.type === 'workspace') && E.handoff(r3, tok(r3, 'uir').id, { summary: 'b' }).effects.find(e => e.type === 'merge');
  B = C.branchLines({ type: 'effect-done', effectId: 'e9', result: { merged: ['w1'], conflicts: [] } }, rec(r4, [{ ...mergeEf, id: 'e9' }]), rec(r4), f);
  ok(mergeEf.branch.name === 'UI' && B.mergeLine === true && B.lines[0].main === "UI's work merged into Mobile lead's folder (round 1)", 'timeline: a branch\'s work merged into its manager\'s folder is said so (not "Branches merged back together")');
  B = C.branchLines({ type: 'effect-done', effectId: 'e9', result: { merged: [], conflicts: [{ files: ['same.txt'] }] } }, rec(r4, [{ ...mergeEf, id: 'e9' }]), rec(r4), f);
  ok(/did not merge into Mobile lead's folder/.test(B.lines[0].main) && B.lines[0].sub === 'same.txt' && B.lines[0].k === 'escalate', 'timeline: and a merge that did not fit says which files and who was told');
  B = C.branchLines({ type: 'effect-done', effectId: 'e1', result: { merged: ['w1'] } }, rec(r4, [{ id: 'e1', type: 'merge', from: ['w1'], into: 'main' }]), rec(r4), f);
  ok(B.lines.length === 0 && B.mergeLine === false, 'timeline: a Join\'s merge keeps its own line');
  ok(C.branchLines({ type: 'handoff' }, null, null, f).lines.length === 0, 'timeline: a run that cannot be read gives no lines, not an error');

  // F45: a round ended by an escalation reads "escalated", for the manager it went to, until the branch goes out again.
  const list = (run, who) => Object.fromEntries(E.requirements(run, tok(run, who).id).branches.list.map(b => [b.id, b]));
  ok(list(esc.run, 'lead').ui.escalated === true && !list(esc.run, 'lead').ui.out && C.branchStateText(list(esc.run, 'lead').ui) === 'escalated in round 2', 'escalated: the manager it went to reads "escalated in round 2", not "back"');
  const msg = stepMessage({ run: esc.run, effect: esc.effects.find(e => e.type === 'activate'), req: E.requirements(esc.run, tok(esc.run, 'lead').id), wsPath: '/w' });
  ok(/"UI": escalated in round 2 \(it did not come back with its work done\)/.test(msg), 'escalated: and its step message says so');
  const up = E.handoff(esc.run, tok(esc.run, 'lead').id, { escalate: 'Nobody here can decide' });
  ok(list(up.run, 'manager').mobile.escalated === true && E.branchesIn(up.run).find(b => b.rosterId === 'manager').list.find(b => b.id === 'mobile').escalated === true, 'escalated: a manager\'s own escalation reads "escalated" to the Director');
  const resent = E.handoff(up.run, tok(up.run, 'manager').id, { summary: 'again', send: ['mobile'] });
  const dirNow = E.branchesIn(resent.run).find(b => b.rosterId === 'manager').list.find(b => b.id === 'mobile');
  ok(!(resent.run.branchEscalated || {})['dir|mobile'] && !dirNow.escalated && dirNow.out, 'escalated: sent out again, it is simply out');
  // A waiting manager is described too (the dry run lists it, to send another branch meanwhile).
  const idle = r2.tokens.find(t => t.nodeId === 'dir');
  const req = E.requirements(r2, idle.id);
  ok(idle.status === 'idle' && req && req.waiting === true && req.branches.list.find(b => b.id === 'web').out && E.requirements(r1, r1.tokens.find(t => t.nodeId === 'dir').id).waiting === true, 'dry run: a waiting manager is listed with its branches, to send another one out');
}

// ─── A word a person hears (F65) ───
{
  const { describePending } = await import('../src/voice/tools.js');
  const note = describePending({ escalated: true, routedTo: 'manager', requestId: 'x' }).note;
  ok(note === 'A factory employee\'s request: its manager decides.' && !/Manager/.test(note), 'voice: an employee\'s request is said to go to "its manager"');
}

// ─── The names the validator uses (F44) ───
{
  const old = standard(); old.roster[0].name = 'Manager'; old.nodes.find(n => n.id === 'mgr').label = 'Manager: next card';
  old.edges = old.edges.filter(e => e.id !== 'eFin');
  const v = validateFactory(old).errors.find(e => e.code === 'output-unwired');
  ok(v && /"Director: next card" has nowhere to go for its Finish/.test(v.message) && v.fix === 'Connect its Finish to End.', 'validator: an old factory\'s Director node is named as it is shown');
  const f = branched(); f.nodes.find(n => n.id === 'lead').label = ''; f.edges = f.edges.filter(e => e.id !== 'eLeadFin');
  const w = validateFactory(f).errors.find(e => e.code === 'output-unwired' && e.nodeId === 'lead');
  ok(w && /"Mobile lead" has nowhere to go for its Finish/.test(w.message) && /^Connect its Finish to its own manager/.test(w.fix) && w.fix !== 'Connect it to the next step.', 'validator: a manager\'s node without a label is named by its person, and its Finish goes to its own manager (or on, along that manager\'s branch: Finish onward)');
  const g = branched(); g.nodes.find(n => n.id === 'api').label = ''; g.nodes.push({ id: 'lonely', type: 'employee', employeeId: '', label: '' });
  const msgs = validateFactory(g).errors.map(e => e.message).join(' | ');
  ok(/"A step" has no employee assigned|"A step" can never be reached/.test(msgs) && !/"employee"|"manager"/.test(msgs), 'validator: a step without label or person is "A step", never the stored type');
}

// ─── Phase 7a: a department's Finish leading on, returns inside frames, closed departments ───
{
  const { redesign } = await import('./fixtures/flow-canvas/redesign.mjs');
  const f = layoutFactory(redesign());
  const deps = C.departments(f);
  const web = deps.get('weblead');
  ok(web && ['dShell', 'paneldev', 'shelldev', 'tokensdev', 'weblead', 'webrev'].every(id => web.members.has(id)) && !web.members.has('webtester') && !web.members.has('dWeb'),
    'Finish onward: the Web shell frame holds its own steps; Web tester and Approved?, after its Finish, are the Director\'s branch, not in the frame');
  const flow = draw(f);
  const fin = flow.edges.find(e => e.source === 'weblead' && e.sourceHandle === 'finish');
  ok(fin && fin.data.role === 'finish' && fin.data.label === 'Finish' && fin.target === 'webtester', 'Finish onward: the Finish is drawn as a Finish ("Finish", --ok) leaving the frame to the step after it');
  const frame = flow.nodes.find(n => n.type === 'frame' && n.data.managerNodeId === 'weblead');
  const inside = (id) => { const p = f.nodes.find(n => n.id === id).position; return p.x >= frame.position.x && p.x <= frame.position.x + frame.width && p.y >= frame.position.y && p.y <= frame.position.y + frame.height; };
  ok(frame && !inside('webtester') && !inside('dWeb') && inside('shelldev') && inside('dShell'), 'Finish onward: the frame\'s box is round its own steps only');
  ok(frame && frame.data.dept === 'Web shell' && frame.data.sub === 'Web lead, 3 branches, 5 people', 'frames: the title line and "Web lead, 3 branches, 5 people" under it');
  ok(flow.nodes.some(n => n.type === 'dirframe' && n.data.title === 'Crundi redesign'), 'frames: the Director\'s department is the whole factory');

  // Returns inside their frame: every loop whose two ends are in one department runs in a lane inside that department's frame.
  const lanesOk = [];
  for (const e of flow.edges.filter(x => x.data.laneX != null)) {
    const home = C.homeOf(deps, e.source) && C.homeOf(deps, e.target) && C.homeOf(deps, e.source) === C.homeOf(deps, e.target) ? C.homeOf(deps, e.source) : '';
    if (!home) continue;
    const fr = flow.nodes.find(n => n.type === 'frame' && n.data.managerNodeId === home);
    lanesOk.push(fr && e.data.laneX > fr.position.x && e.data.laneX < fr.position.x + fr.width ? '' : e.id);
  }
  ok(lanesOk.length >= 3 && lanesOk.every(x => !x), `returns: the ${lanesOk.length} loops and returns inside Web shell and the others run inside their own frame` + (lanesOk.filter(Boolean).length ? ': ' + lanesOk.filter(Boolean).join(', ') : ''));
  const role = (src, tgt, h) => flow.edges.find(e => e.source === src && e.target === tgt && (!h || e.sourceHandle === h))?.data;
  ok(role('paneldev', 'weblead')?.role === 'return' && role('paneldev', 'weblead').label === 'Panels back', 'returns: a branch\'s last step back to its manager is a return, "Panels back"');
  ok(role('dShell', 'weblead', 'yes')?.label === 'yes: back to Web lead' && role('dShell', 'shelldev', 'no')?.label === 'no, max 3' && role('dShell', 'shelldev', 'no').role === 'flow', 'edge words: "yes: back to Web lead" and "no, max 3" on the line');
  ok(role('weblead', 'shelldev', 'shell')?.role === 'branch' && role('weblead', 'shelldev', 'shell').label === 'Shell', 'edge words: a branch going out carries its name');
  ok(role('dWeb', 'dir', 'yes')?.label === 'yes: back to the Director', 'edge words: after a Finish led on, the branch still ends at the Director ("yes: back to the Director")');

  // Closed departments: the frame alone, its branches as chips, its Finish leaving to the step after it.
  const closed = C.toFlow(f, { validation: validateFactory(f), selection: null, run: null, readOnly: false, closed: new Set(['weblead', 'designlead']) });
  const ids = new Set(closed.nodes.map(n => n.id));
  const dept = closed.nodes.find(n => n.id === 'designlead');
  ok(dept && dept.type === 'dept' && dept.data.branches.map(b => b.name).join() === 'Tokens,Type,Icons' && dept.data.dept === 'Design system', 'closed: Design system is one box with its branches as chips (Tokens, Type, Icons)');
  ok(!['tokw', 'typew', 'iconw', 'shelldev', 'webrev', 'dShell', 'paneldev', 'tokensdev'].some(id => ids.has(id)) && ids.has('webtester') && ids.has('dWeb'), 'closed: the steps inside are not drawn; the steps after a Finish that led on still are');
  ok(!closed.nodes.some(n => n.type === 'frame' && (n.data.managerNodeId === 'weblead' || n.data.managerNodeId === 'designlead')), 'closed: no open frame is drawn for a closed department');
  const cfin = closed.edges.find(e => e.source === 'weblead' && e.sourceHandle === 'finish');
  ok(cfin && cfin.target === 'webtester' && closed.edges.find(e => e.source === 'designlead' && e.sourceHandle === 'finish')?.target === 'dir', 'closed: each keeps its Finish, Web shell\'s leading on to Web tester');
  ok(closed.edges.some(e => e.source === 'dWeb' && e.target === 'weblead') && closed.edges.some(e => e.source === 'dir' && e.target === 'designlead'), 'closed: the edges into a closed department arrive at its box');
  ok(closed.edges.every(e => ids.has(e.source) && ids.has(e.target)), 'closed: every edge drawn has both its ends drawn');
  ok(closed.edges.every(e => !(e.source === e.target)), 'closed: no edge inside a closed department is left as a loop on its box');
  const dir = closed.nodes.find(n => n.type === 'dirframe');
  ok(dir && dir.position.x <= dept.position.x && dir.position.x + dir.width >= dept.position.x + C.CLOSED_W, 'closed: the Director\'s frame still holds the closed box');
  const all = C.allDepartments(f);
  ok([...all].sort().join() === 'andlead,designlead,qalead,weblead', 'Close all: every department of the factory');
  const store = new Map(); const fake = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  C.saveClosed('fac_x', new Set(['weblead']), fake);
  ok([...C.loadClosed('fac_x', fake)].join() === 'weblead' && C.loadClosed('fac_y', fake).size === 0, 'closed: kept per factory on this device');
  C.saveClosed('fac_x', new Set(), fake);
  ok(!store.size, 'Open all: nothing kept once every department is open');
  fake.setItem('crundi.factoryFlow.closed:fac_z', '{not json');
  ok(C.loadClosed('fac_z', fake).size === 0, 'closed: a broken stored value opens everything, no error');

  // Where a Finish may go.
  const t1 = C.finishTargets(f, 'weblead', { onward: true });
  ok(t1.has('dir') && t1.has('webtester') && t1.has('dWeb') && !t1.has('specw') && !t1.has('end') && !t1.has('shelldev') && !t1.has('weblead'), 'Finish onward: the Web lead\'s Finish may go to the Director or a step of the Director\'s branch Web, nothing else');
  ok([...C.finishTargets(f, 'weblead')].join() === 'dir', 'Finish onward: without the capability, only its parent (today\'s rule)');
  ok([...C.finishTargets(f, 'dir', { onward: true })].join() === 'end', 'Finish: the Director\'s goes to End only');
  const loose = clone(f); loose.edges = loose.edges.filter(e => e.target !== 'andlead');
  ok([...C.finishTargets(loose, 'andlead', { onward: true })].sort().join() === 'designlead,dir,qalead,weblead', 'Finish: a manager not wired in yet keeps today\'s rule (any manager\'s node)');
  const dsel = C.toFlow(f, { validation: validateFactory(f), selection: null, run: null, readOnly: false, finishDrag: { source: 'weblead', targets: t1 } });
  const lit = dsel.nodes.filter(n => n.data && n.data.connect === 'ok').map(n => n.id).sort().join();
  ok(lit === 'dWeb,dir,webtester' && dsel.nodes.find(n => n.id === 'specw').data.connect === 'dim' && dsel.nodes.find(n => n.id === 'weblead').data.connect === '', 'Finish drag: the valid targets lit, the rest dim, the dragged one neither');
}

// ─── Phase 7a: the live run on the canvas ───
{
  const { readFileSync } = await import('node:fs');
  const { reduce } = await import('../src/factory-journal.js');
  const L = await import('../tools/factory-flow/src/live.js');
  const runs = JSON.parse(readFileSync(new URL('./fixtures/flow-canvas/runs.json', import.meta.url), 'utf8').replace(/\r\n/g, '\n'));
  const fold = (events) => { const recs = [null]; for (let i = 0; i < events.length; i++) recs.push(reduce(recs[i], events[i])); return recs; };
  const decorOf = (k, live = true) => {
    const { events, run } = runs[k];
    const recs = fold(events);
    const rec = recs[events.length];
    const times = L.timesOf(events, recs);
    return { d: L.liveDecor({ f: rec.state.snapshot, state: rec.state, run: live ? run : null, live, times }), times, rec };
  };
  const { d, times } = decorOf('running');
  ok(times.hot.size > 0, 'live: the hot path is the edges the last step took');
  ok(d.nodes.get('dir').sub === '2 of 2 out' && d.nodes.get('lead').sub === '2 of 2 out', 'live: a manager says how many of its branches are out ("2 of 2 out")');
  ok(d.nodes.get('dir').dot === 'live' && d.nodes.get('dir').since > 0, 'live: a working department\'s manager has the live dot and a timer from when it got there');
  ok(d.nodes.get('api').dot === 'done' && d.nodes.get('api').tick && /^Back \d\d:\d\d$/.test(d.nodes.get('api').sub), 'live: a step done has the tick and "Back 21:38"');
  ok(d.nodes.get('wr').notStarted && d.nodes.get('wr').dot === 'idle', 'live: a step not reached yet is drawn not started');
  ok(d.nodes.get('dParts').dot === 'done' && !d.nodes.get('dParts').notStarted, 'live: a decision passed through is done, not "not started"');
  ok(d.nodes.get('sync').dot === 'live' && d.nodes.get('sync').since > 0, 'live: a person at work has the live dot and a timer');
  ok(d.edges.get('eBackend').chip && d.edges.get('eBackend').chip.round === 2 && d.edges.get('eBackend').chip.dot === 'live' && d.edges.get('eMobile').chip.round === 1, 'live: a branch going out carries its round ("Backend r2", "Mobile r1")');
  ok(d.frames.get('lead').sub === 'Out, round 1', 'live: the department\'s frame says "Out, round 1" (its round in the Director\'s branch)');
  ok(d.out.map(o => o.name).sort().join() === 'Backend,Mobile,UI,Web' && d.out.find(o => o.name === 'Backend').round === 2 && d.out.every(o => o.since > 0), 'live: Out now lists every branch out, with its round and a timer');
  ok(d.edges.get('eWebNo').roundsUsed === 0, 'live: a loop says its rounds used ("no, 0 of 2")');
  const p = decorOf('paused');
  ok([...p.d.nodes.values()].every(x => !x.since) && p.d.out.every(o => !o.since), 'paused: no timer runs (still times)');
  const fz = decorOf('finished');
  ok(!fz.d.out.length && fz.d.nodes.get('lead').tick && /^Finished/.test(fz.d.nodes.get('lead').sub) && [...fz.d.nodes.values()].every(x => !x.since), 'finished: nothing out, the department finished, nothing ticks');
  const replay = decorOf('running', false);
  ok([...replay.d.nodes.values()].every(x => !x.since), 'replay: a point in the past has no running timer');
  const withView = L.liveDecor({ f: decorOf('running').rec.state.snapshot, state: decorOf('running').rec.state, run: runs.running.run, live: true, times,
    view: { line: '2 waiting on you', tree: [{ id: 'x', state: { dot: 'warn', since: 5, text: '' }, sub: '12:40 needs you', subTone: 'warn', target: { nodeId: 'uia' } }], out: [{ home: 'lead', branch: 'ui', name: 'UI', dept: 'Mobile', round: 1, of: 3, words: 'UI agent', tone: '', since: 7 }], returns: [{ home: 'dir', branch: 'web', name: 'Web', what: 'back', words: 'read by the Director now', at: '2026-12-13T21:02:00Z', reading: true }], departments: [{ nodeId: 'lead', state: 'after', round: 1, finishedAt: '2026-12-13T21:02:00Z', after: { nodeId: 'x', label: 'Web tester' } }] } });
  ok(withView.nodes.get('uia').sub === '12:40 needs you' && withView.nodes.get('uia').dot === 'warn' && withView.out.length === 1 && withView.out[0].of === 3 && withView.returns[0].words === 'read by the Director now', 'view: the server\'s words and states are used as they are');
  ok(/^Finished \d\d:\d\d, then Web tester$/.test(withView.frames.get('lead').sub) && withView.frames.get('director').sub === '2 waiting on you', 'view: a department whose Finish led on says "Finished 21:02, then Web tester"');
  const esc = L.liveDecor({ f: decorOf('running').rec.state.snapshot, state: decorOf('running').rec.state, run: runs.running.run, live: true, times, view: { line: '', tree: [], out: [], returns: [], departments: [{ nodeId: 'lead', state: 'escalated', round: 2 }] } });
  ok(esc.frames.get('lead').sub === 'Escalated in round 2' && esc.frames.get('lead').tone === 'warn', 'view: a department whose manager escalated says so, in amber');
  const said = (over, history, tokens = []) => { const st = decorOf('running').rec.state; return L.liveDecor({ f: st.snapshot, state: { ...st, history, tokens, branches: {}, edgeCounts: {}, returns: {} }, run: null, live: false, times: { ...times, handedAt: new Map([['lead', '2026-12-13T21:02:00Z']]) }, view: over }).frames.get('lead'); };
  const ns = said({ line: '', tree: [], out: [], returns: [], departments: [{ nodeId: 'lead', state: 'not-started', round: 0 }] }, []);
  ok(ns.sub === 'Not started' && ns.tone === 'idle', 'view: a department not started yet is faded, as without the view (F263)');
  const fin = { seq: 7, type: 'handoff', nodeId: 'lead', finish: true };
  ok(/^Finished \d\d:\d\d(, then .+)?$/.test(said(null, [fin]).sub), 'no view: a department whose manager finished says when');
  ok(said(null, [fin], [{ id: 't9', nodeId: 'lead', status: 'work' }]).sub === 'Working', 'no view: at work again in the next round, it says "Working", not "Finished" (F266)');
  ok(said(null, [fin, { seq: 9, type: 'escalate', nodeId: 'lead' }]).sub === '' && said(null, [{ seq: 3, type: 'handoff', nodeId: 'lead' }]).sub === '', 'no view: a department that escalated or was stopped is not "Finished"; its frame keeps its own line (F266)');
}

// ─── Phase 7a: the department-aware layout (Tidy, a new factory, a template) ───
{
  const { redesign } = await import('./fixtures/flow-canvas/redesign.mjs');
  const { factoryTemplates } = await import('../src/factory-templates.js');
  const { readdirSync, readFileSync, existsSync } = await import('node:fs');
  const { join, dirname } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  // Real factories kept as fixtures (this run's own definition, exported from the server), when there are any.
  const dir = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'flow-canvas', 'factories');
  const kept = existsSync(dir) ? readdirSync(dir).filter(x => x.endsWith('.json')).map(x => { const j = JSON.parse(readFileSync(join(dir, x), 'utf8')); return [x.replace(/\.json$/, ''), j.definition || j.factory || j]; }) : [];
  const { big } = await import('./fixtures/flow-canvas/redesign.mjs');
  const cases = [['the example', branched()], ['the mockup\'s factory', redesign()], ['the big factory (Finish onward, a department in a department)', big()], ['three levels', threeLevels()], ...factoryTemplates().map(t => ['template ' + t.name, t]), ...kept];
  const laneHome = (f, flow) => {
    const deps = C.departments(f);
    const bad = [];
    for (const e of flow.edges.filter(x => x.data.laneX != null)) {
      const a = C.homeOf(deps, e.source), b = C.homeOf(deps, e.target);
      if (!a || a !== b) continue;
      const fr = flow.nodes.find(n => n.type === 'frame' && n.data.managerNodeId === a);
      // Its upright and its runs to and from it, 8 px inside its own frame at least (F23, F38).
      const inX = (x) => x >= fr.position.x + C.SIDE_IN && x <= fr.position.x + fr.width - C.SIDE_IN, inY = (y) => y >= fr.position.y + C.SIDE_IN && y <= fr.position.y + fr.height - C.SIDE_IN;
      if (!(fr && inX(e.data.laneX) && (e.data.laneDown == null || inY(e.data.laneDown)) && (e.data.laneUp == null || inY(e.data.laneUp)))) bad.push(e.id);
    }
    return bad;
  };
  for (const [name, raw] of cases) {
    const f = layoutFactory(raw);
    const flow = draw(f);
    const spots = new Set(f.nodes.map(n => n.position.x + ',' + n.position.y));
    const ov = overlaps(f), intr = intruders(f), lanes = laneHome(f, flow), snd = sound(f);
    ok(ov.length === 0 && intr.length === 0 && lanes.length === 0 && snd === '' && spots.size === f.nodes.length,
      `layout, ${name}: no frames overlapping, no step inside another department's frame, every return in a lane inside its own frame, one place each` + [ov.join('; '), intr.join('; '), lanes.join(' '), snd].filter(Boolean).map(x => ': ' + x).join(''));
    // F171: every department's members are what the server's branchTree puts in it (its branches, and the departments inside).
    {
      const t = branchTree(f), deps = C.departments(f), off = [];
      const under = (id, M) => { for (let at = t.nodeBranch.get(id), g = 0; at && g < 80; at = t.nodeBranch.get(at.home), g++) if (at.home === M) return true; return false; };
      for (const [M, d] of deps) for (const n of f.nodes) if (n.id !== M && d.members.has(n.id) !== under(n.id, M)) off.push(M + ':' + n.id);
      ok(off.length === 0, `departments, ${name}: the members of each department are the server's (branchTree)` + (off.length ? ': ' + off.join(', ') : ''));
    }
    // The words on side lines (placeSideWords, F23): none on a step, none on other words; every side line 8 px inside the Director's frame (F38).
    {
      const dir = flow.nodes.find(n => n.type === 'dirframe');
      const steps = f.nodes.map(n => ({ id: n.id, x0: n.position.x, y0: n.position.y, x1: n.position.x + W, y1: n.position.y + H }));
      const words = flow.edges.filter(e => e.data.labelX != null).map(e => { const w = C.wordsWidth(e.data.label); return { id: e.id, x0: e.data.labelX - w / 2, x1: e.data.labelX + w / 2, y0: e.data.labelY - 10, y1: e.data.labelY + 10 }; });
      const meet = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
      const onStep = [], stacked = [], outside = [];
      for (const w of words) for (const st of steps) if (meet(w, st)) onStep.push(w.id + ' on ' + st.id);
      for (let i = 0; i < words.length; i++) for (let j = i + 1; j < words.length; j++) if (meet(words[i], words[j])) stacked.push(words[i].id + '/' + words[j].id);
      if (dir) for (const e of flow.edges) for (const x of [e.data.laneX]) if (x != null && !(x >= dir.position.x + C.SIDE_IN && x <= dir.position.x + dir.width - C.SIDE_IN)) outside.push(e.id);
      ok(onStep.length === 0 && stacked.length === 0, `layout, ${name}: the words on side lines cover no step and no other words` + [onStep.join(', '), stacked.join(', ')].filter(Boolean).map(x => ': ' + x).join(''));
      if (dir) ok(outside.length === 0, `layout, ${name}: every lane runs at least 8 px inside the Director's frame` + (outside.length ? ': ' + outside.join(', ') : ''));
    }
    // Each Finish as it is really drawn (its route, else React Flow's way round) goes through no step, its own ends neither but on its first and last run (F220).
    {
      const at = new Map(f.nodes.map(n => [n.id, n.position])), through = [];
      for (const e of flow.edges.filter(x => x.sourceHandle === 'finish' && x.data.laneX == null)) {
        const a = at.get(e.source), b = at.get(e.target), sx = a.x + W, sy = a.y + H / 2, tx = b.x + W / 2, ty = b.y;
        const pts = e.data.route ? e.data.route.map(p => [p.x, p.y])
          : sx + 16 < tx && sy <= ty - 16 ? [[sx, sy], [tx, sy], [tx, ty]] : [[sx, sy], [sx + 16, sy], [sx + 16, ty - 16], [tx, ty - 16], [tx, ty]];
        // Its own two ends only on its first and its last run (F220).
        for (const n of f.nodes) for (let i = 1; i < pts.length; i++) {
          if ((n.id === e.source && i === 1) || (n.id === e.target && i === pts.length - 1)) continue;
          const [px, py] = pts[i - 1], [qx, qy] = pts[i], o = n.position;
          if (Math.max(px, qx) > o.x && Math.min(px, qx) < o.x + W && Math.max(py, qy) > o.y && Math.min(py, qy) < o.y + H) { through.push(e.id + ' through ' + n.id); break; }
        }
      }
      ok(through.length === 0, `layout, ${name}: no Finish runs through a step` + (through.length ? ': ' + through.join(', ') : ''));
    }
  }
  // The mockup's shape: the Director's departments one under the other on the left, its one-step branches in rows on the right, Finish onward steps in a column to the department's right.
  const f = layoutFactory(redesign());
  const P = (id) => f.nodes.find(n => n.id === id).position;
  const frameOf = (id) => draw(f).nodes.find(n => n.type === 'frame' && n.data.managerNodeId === id);
  const web = frameOf('weblead'), uat = frameOf('qalead');
  ok(web.position.y + web.height < uat.position.y && Math.abs(web.position.x - uat.position.x) < 40, 'layout: the Director\'s departments stand one under the other in the left column (Web shell over UAT)');
  ok(P('specw').x > web.position.x + web.width && P('askOrder').x > web.position.x + web.width && P('specw').y < P('askOrder').y, 'layout: the Director\'s one-step branches (Spec writer, Ask me) are rows in a column on the right');
  ok(P('webtester').x > web.position.x + web.width && P('webtester').y < P('weblead').y + 60 && P('dWeb').y > P('webtester').y && P('specw').x > P('webtester').x + 200,
    'layout: the steps after Web shell\'s Finish stand in a column to its frame\'s right from its manager\'s row (Web tester, then Approved?), the right column beyond them');
  ok(P('dir').x > web.position.x + web.width / 2 && P('end').y === P('dir').y, 'layout: the Director heads the factory, the Result on its row');
  // A department compact: its branches side by side under its manager, its height its own (not the factory's rows).
  ok(web.height < 520 && web.width < 900 && P('shelldev').y === P('paneldev').y && P('paneldev').y === P('tokensdev').y && P('weblead').y < P('shelldev').y, 'layout: Web shell is compact, its manager on top and its three branches side by side under it');
  // Saved positions are kept: only Tidy (or a factory written without positions) lays out.
  const drawn = redesign(); drawn.nodes.forEach((n, i) => { n.position = { x: i * 300, y: 7 }; });
  ok(!(await import('../src/factory-model.js')).needsLayout(drawn), 'layout: a drawn factory is not laid out again (needsLayout false), so saved positions stay until Tidy');
}

// The drawing as toFlow makes it (F23, F38, F217, F220, F233), held by scripts/fixtures/flow-canvas/check.mjs: every
// example four ways (open, every department closed, tidied from a scrambled drawing then closed, and then opened
// again) and with each department closed alone, at the sizes Android draws, 200 × 56, the web's guessed widths and
// the widest the web draws: no line through a step or a closed box, no words on a step, a closed box or other words
// nor across a frame's border, every line and its words 8 px inside the frame of its ends and the Director's, no step
// in a frame not its own. And with a dry run's holder on every step: no floating mark, the step says it (F247).
{
  const { layoutExamples } = await import('./fixtures/flow-canvas/redesign.mjs');
  const { drawingProblems, sizesFor } = await import('./fixtures/flow-canvas/check.mjs');
  const small = ['decision', 'join', 'start', 'wait'];
  const h = (n) => (n.type === 'manager' && !n.employeeId ? 56 : n.type === 'manager' ? 52 : small.includes(n.type) ? 32 : 44);
  const sets = (f) => [['Android\'s sizes', sizesFor(f)], ['200 × 56', {}], ['the web\'s guessed widths', sizesFor(f, (n) => [layoutWidthOf(f, n), h(n)])],
    ['the widest the web draws', sizesFor(f, (n) => [n.type === 'manager' && !n.employeeId ? 260 : n.type === 'manager' ? 240 : small.includes(n.type) ? 160 : 200, h(n)])]];
  const kinds = ['work', 'answer', 'ask', 'join', 'wait', 'delegated', 'idle'];
  for (const [name, raw0] of layoutExamples()) {
    const raw = normalizeFactory(raw0);
    const open = layoutFactory(raw);
    const messy = clone(open); messy.nodes.forEach((n, i) => { n.position = { x: (i * 97) % 400, y: (i * 53) % 300 }; });
    const tidy = layoutFactory(messy);
    const all = C.allDepartments(open);
    const ways = [['open', open, new Set()], ['every department closed', open, all], ['tidied then closed', tidy, all], ['tidied then opened again', tidy, new Set()], ...[...all].map(id => [id + ' closed alone', tidy, new Set([id])])];
    const found = [];
    for (const [how, f, closed] of ways) for (const [sz, sizes] of sets(f)) {
      const flow = C.toFlow(f, { validation: validateFactory(f), selection: null, run: null, readOnly: false, sizes, closed });
      for (const p of drawingProblems(f, flow, sizes)) found.push(how + ', ' + sz + ': ' + p);
    }
    ok(found.length === 0, `drawing, ${name}: ${ways.length} ways × 4 sizes, no line through a step or a closed box, no words on a step or on words, everything inside its frame` + (found.length ? ':\n      ' + found.slice(0, 12).join('\n      ') : ''));
    const tokens = open.nodes.filter(n => n.type !== 'start' && n.type !== 'end').flatMap((n, i) => (i % 5 === 0 ? [{ nodeId: n.id, status: kinds[i % 7] }, { nodeId: n.id, status: 'work' }] : [{ nodeId: n.id, status: kinds[i % 7] }]));
    // A dry run's holder on every step (F247): no floating mark; the step says it itself, and so does a closed box.
    const flows = [new Set(), all].map(closed => C.toFlow(open, { validation: validateFactory(open), selection: null, run: { tokens }, readOnly: false, sizes: sizesFor(open), closed }));
    const leftover = flows.flatMap(fl => fl.nodes.filter(n => n.data && ('holdAt' in n.data || 'holdWidth' in n.data)).map(n => n.id));
    const held = flows[0].nodes.filter(n => n.data && n.data.node && (n.data.tokens || []).length);
    const wrong = held.filter(n => { const l = C.holdLive(n.data.tokens); return !l || l.sub !== C.holdWords(n.data.tokens) || !l.dot; }).map(n => n.id);
    const boxes = flows[1].nodes.filter(n => n.type === 'dept');
    const lost = boxes.filter(n => { const d = C.departments(open).get(n.id); return (n.data.tokens || []).length !== tokens.filter(t => t.nodeId === n.id || d.members.has?.(t.nodeId) || (Array.isArray(d.members) && d.members.includes(t.nodeId))).length; }).map(n => n.id);
    ok(leftover.length === 0 && held.length > 0 && wrong.length === 0 && lost.length === 0 && !flows.some(fl => drawingProblems(open, fl, sizesFor(open)).length),
      `dry run, ${name}: no holder mark; each held step's dot and sub line say who holds it, a closed box those of its steps (F247)` + JSON.stringify({ leftover, wrong, lost }));
  }
}

// "×N" counts only those who hold a step or a closed department that way (F262).
{
  const h = (...s) => C.holdWords(s.map(status => ({ status })));
  ok(h('idle', 'work') === 'Working' && h('idle', 'work', 'work') === 'Working ×2' && h('join', 'wait', 'idle') === 'Waiting ×2' && h('idle') === 'Waiting for its branches' && h() === '', 'dry run: one at work and one waiting is "Working", two at work "Working ×2" (F262)');
}

// Lines are searched for once (F255): the same drawing again (a selection, a run's news) takes the last one's, and while a
// step is dragged a line whose ends have not moved keeps its points and the others are drawn plainly; let go, every line
// is as a drawing made from nothing has it.
{
  const { layoutExamples } = await import('./fixtures/flow-canvas/redesign.mjs');
  const pts = (fl) => JSON.stringify(fl.edges.map(e => [e.id, e.data.route]));
  const ms = (fn) => { const t = performance.now(); const v = fn(); return [v, performance.now() - t]; };
  for (const [name, raw] of layoutExamples().filter(([n]) => /big|crundi/.test(n))) {
    const f = layoutFactory(normalizeFactory(raw)), by = validateFactory(f), draw = (g, o = {}) => C.toFlow(g, { validation: by, selection: null, run: null, readOnly: false, sizes: {}, closed: new Set(), ...o });
    const [first, t1] = ms(() => draw(f)), [again, t2] = ms(() => draw(f, { selection: { kind: 'node', id: f.nodes[2].id } }));
    ok(pts(first) === pts(again), `${name}: a selection draws the same lines, none searched for again (${t1.toFixed(1)} ms, then ${t2.toFixed(1)})`);
    const id = f.nodes.find(n => n.type === 'employee').id;
    const moved = { ...f, nodes: f.nodes.map(n => (n.id === id ? { ...n, position: { x: n.position.x + 37, y: n.position.y + 21 } } : n)) };
    const [drag, t3] = ms(() => draw(moved, { draft: first.routes }));
    const loose = drag.edges.filter(e => e.source !== id && e.target !== id && e.data.route && !e.data.laneX && !first.edges.find(x => x.id === e.id)?.data.laneX);
    const ends = (e) => JSON.stringify([e.data.route[0], e.data.route[e.data.route.length - 1]]);
    const kept = loose.filter(e => { const o = first.edges.find(x => x.id === e.id); return ends(o) !== ends(e) || JSON.stringify(o.data.route) === JSON.stringify(e.data.route); });
    ok(loose.length > 3 && kept.length === loose.length && drag.edges.every(e => e.data.role === 'note' || e.data.route), `${name}: while a step is dragged the other lines stay as they were (${t3.toFixed(1)} ms)`);
    const settled = pts(draw(moved)); draw(f); for (let i = 0; i < 5; i++) draw({ ...f, nodes: f.nodes.map(n => (n.id === id ? { ...n, position: { x: n.position.x + 90 + i, y: n.position.y } } : n)) });
    ok(pts(draw(moved)) === settled, `${name}: let go, the lines are those of a drawing made from nothing`);
  }
}

// A new node never shares a layout cell with another (the store would lay the whole factory out again on save).
{
  const f = layoutFactory((await import('./fixtures/flow-canvas/redesign.mjs')).redesign());
  const p = C.freeSpot(f.nodes, f.nodes[3].position);
  const { needsLayout } = await import('../src/factory-model.js');
  {
    const two = { ...f, nodes: f.nodes.map((n, i) => (i === 4 ? { ...n, position: { ...f.nodes[3].position } } : n)) };
    const piled = { ...f, nodes: f.nodes.map((n) => ({ ...n, position: { x: 0, y: 0 } })) };
    ok(!needsLayout(two) && needsLayout(piled) && needsLayout({ nodes: [{ id: 'a', position: { x: 0, y: 0 } }, { id: 'b', position: { x: 5, y: 5 } }] }),
      'F5: two steps dropped on one spot keep their saved positions (no layout on save); a factory piled on one spot (written as text) is laid out');
  }
  ok(!needsLayout({ ...f, nodes: [...f.nodes, { id: 'new', type: 'employee', position: p }] }) && (p.x !== f.nodes[3].position.x || p.y !== f.nodes[3].position.y), 'freeSpot: a new node dropped on another moves to a free cell, so saving keeps every position');
}

// The editor's saves (tools/factory-flow/src/saver.js; the bundle itself is driven in test-factory-flow-idle.mjs).
{
  const { saver, leaveQuestion, notWithout, whyNot } = await import('../tools/factory-flow/src/saver.js');
  let have = 3, answers = [], bases = [], said = [];
  const make = () => { have = 3; answers = []; bases = []; said = []; return saver({ version: 3, told: (st) => said.push(st), send: (v) => { bases.push(v); return new Promise((res, rej) => answers.push({ yes: () => (v === have ? res({ ok: true, factory: { version: ++have } }) : res({ ok: false, conflict: true })), no: (r) => res(r), fail: rej })); } }); };
  const turn = () => new Promise(r => setTimeout(r, 0));
  let s = make();
  s.touch(); const one = s.save(); s.touch(); const two = s.save(), three = s.save();
  ok(bases.join() === '3' && said.join() === 'dirty,saving', 'saves: a second one asked for while one is out waits');
  answers[0].yes(); await turn(); answers[1].yes();
  ok((await one) && (await two) && (await three) && bases.join() === '3,4' && s.state === 'saved' && !s.dirty, 'saves: it goes after it, once, on the version it brought');
  s.touch(); const all = s.settle(); s.touch(); await turn(); answers[2].yes(); await turn(); answers[3].yes();
  ok((await all) && bases.join() === '3,4,5,6' && !s.dirty, 'saves: leaving waits for what was typed while the save was out');
  s = make(); s.touch(); const bad = s.save(); answers[0].fail(new Error('no line'));
  ok((await bad) === false && s.dirty && s.state === 'error' && s.why === 'no line', 'saves: what was not taken stays unsaved, with why');
  const again = s.save(); answers[1].yes(); ok((await again) && s.state === 'saved', 'saves: and goes with the next one');
  s = make(); have = 9; s.touch(); const c = s.save(); answers[0].yes(); await c;
  s.touch();
  ok(s.state === 'conflict' && s.dirty && !(await s.save(true)) && !(await s.settle()) && bases.length === 1, 'saves: after a conflict the edits stay unsaved, "Changed elsewhere" stays, and nothing more is sent, by hand neither');
  ok(/“Pair” was changed elsewhere/.test(leaveQuestion('Pair', s).body) && leaveQuestion('Pair', s).no === 'Stay', 'saves: leaving then says so');
  s.reset(9); s.touch(); const r = s.save(); answers[1].yes(); ok((await r) && bases.join() === '3,9' && s.state === 'saved', 'saves: reloaded, the next one goes on the version it read');
  s = make(); s.touch(); const off = s.save(); answers[0].fail(new TypeError('Failed to fetch')); await off;
  ok(leaveQuestion('Pair', s).body === 'Your last changes to “Pair” are not saved. The server cannot be reached. Check the connection and try again.', 'saves: a server not reached is said in our words, never the browser\'s', leaveQuestion('Pair', s).body);
  ok(['Failed to fetch', 'NetworkError when attempting to fetch resource.', 'Load failed'].every(m => /^The server cannot be reached\./.test(whyNot(new TypeError(m)))) && whyNot(new Error('The disk is full')) === 'The disk is full', 'whyNot: each browser\'s words; the server\'s own stay');
  ok(notWithout('Not exported', { state: 'error' }) === 'Not exported: your last changes are not saved.' && /^Not copied: this factory was changed elsewhere/.test(notWithout('Not copied', { state: 'conflict' })), 'saves: what does not go on without them says so');
  const q = leaveQuestion('', { state: 'error', why: 'The disk is full' });
  ok(q.title === 'Leave without saving?' && q.body === 'Your last changes to this factory are not saved. The disk is full.' && q.yes === 'Leave without saving', 'saves: leaving says why it could not be saved');
}

// An output drawn again to the step it already leads to is no edit (the connection keeps its limit, its note and its words).
{
  const f = example(), e = f.edges.find(x => x.kind !== 'note' && x.maxRounds > 0) || f.edges.find(x => x.kind !== 'note');
  const n = { id: 'nn', kind: 'note', source: e.source, sourceHandle: 'note', target: e.target };
  ok(C.connected(f, { source: e.source, sourceHandle: e.sourceHandle, target: e.target }) === e && !C.connected(f, { source: e.source, sourceHandle: e.sourceHandle, target: 'elsewhere' })
    && !C.connected(f, { source: n.source, sourceHandle: 'note', target: n.target }) && C.connected({ ...f, edges: [...f.edges, n] }, { source: n.source, sourceHandle: 'note', target: n.target }) === n, 'connect: an output already leading there is found, a note apart from a connection');
  const src = (await import('node:fs')).readFileSync(new URL('../tools/factory-flow/src/Editor.jsx', import.meta.url), 'utf8');
  ok(/if \(connected\(fRef\.current, c\)\) return;\s*let limited/.test(src), 'connect: the editor then changes nothing');
}

// A note's words are on no step (they were under the one its line's middle fell on), nor under an error's card; a
// line's words keep clear of the card too.
{
  const at = (x, y) => ({ x, y });
  const f = {
    name: 'Notes', settings: {}, roster: [{ id: 'manager', name: 'Director' }, { id: 'a', name: 'Writer' }, { id: 'b', name: 'Layout' }],
    nodes: [{ id: 's', type: 'start', position: at(0, 0) }, { id: 'm', type: 'manager', position: at(200, 120) }, { id: 'w', type: 'employee', employeeId: 'a', position: at(40, 460) }, { id: 'l', type: 'employee', employeeId: 'b', position: at(200, 800) }, { id: 'e', type: 'end', position: at(200, 1000) }],
    edges: [{ id: 'e1', kind: 'flow', source: 's', sourceHandle: 'out', target: 'm' }, { id: 'e2', kind: 'flow', source: 'm', sourceHandle: 'out', target: 'l' }, { id: 'e3', kind: 'flow', source: 'l', sourceHandle: 'out', target: 'm', maxRounds: 3 }, { id: 'e4', kind: 'flow', source: 'm', sourceHandle: 'finish', target: 'e' }, { id: 'n1', kind: 'note', source: 'm', sourceHandle: 'note', target: 'l', noteLabel: 'The paper size' }],
  };
  const sizes = Object.fromEntries(f.nodes.map(n => [n.id, { width: W, height: H }]));
  const flowOf = (issues) => C.toFlow(f, { validation: { errors: issues, warnings: [] }, selection: null, run: null, readOnly: false, sizes });
  const words = (fl, id) => { const e = fl.edges.find(x => x.id === id), d = e.data, w = C.wordsWidth(d.label), x = d.wordsX ?? d.labelX, y = d.wordsY ?? d.labelY; return { x0: x - w / 2, x1: x + w / 2, y0: y - 10, y1: y + 10, x, y }; };
  const on = (r, b) => r.x0 < b.x1 && r.x1 > b.x0 && r.y0 < b.y1 && r.y1 > b.y0;
  const steps = f.nodes.map(n => ({ id: n.id, x0: n.position.x, y0: n.position.y, x1: n.position.x + W, y1: n.position.y + H }));
  const free = flowOf([]), n1 = words(free, 'n1');
  ok(Number.isFinite(n1.x) && !steps.some(b => on(n1, b)), 'a note\'s words are on no step', JSON.stringify(n1));
  ok(Math.abs(n1.x - 181) <= 1 && n1.y > 160 && n1.y < 817, '  and on their own line', JSON.stringify(n1));
  const say = '"Writer" has nowhere to go for its output.';
  const errs = steps.map(b => ({ nodeId: b.id, message: say, fix: '' })), fl = flowOf(errs);
  const cards = steps.map(b => ({ x0: b.x1 + 8, x1: b.x1 + 156, y0: b.y0, y1: b.y0 + 60 }));
  const hit = ['e3', 'e4', 'n1'].filter(id => cards.concat(steps).some(b => on(words(fl, id), b)));
  ok(hit.length === 0, 'an error\'s card covers no line\'s words', hit.join());
  const css = (await import('node:fs')).readFileSync(new URL('../tools/factory-flow/src/styles.css', import.meta.url), 'utf8');
  ok(/\.ff-icard \{[^}]*background: linear-gradient\(var\(--ff-bad-dim\), var\(--ff-bad-dim\)\), var\(--ff-bg\);/.test(css), 'and no line is drawn through its words: the card is not see-through');
}

// The web's Dry run, replayed against the server route's fixture (scripts/test-factory-flow-dryrun.mjs).
{
  const { spawnSync } = await import('node:child_process');
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('./test-factory-flow-dryrun.mjs', import.meta.url))], { encoding: 'utf8' });
  ok(r.status === 0, 'dry run: the web\'s steps say what the route says (test-factory-flow-dryrun.mjs)', (r.stdout || '').split('\n').filter(l => l.startsWith('FAIL') || l.startsWith('  ')).join('\n') + (r.stderr || ''));
}

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
