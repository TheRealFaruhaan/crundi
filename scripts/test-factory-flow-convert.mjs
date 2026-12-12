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

import * as C from '../tools/factory-flow/src/convert.js';
import * as E from '../src/factory-engine.js';
import { validateFactory, normalizeFactory, layoutFactory, genId, branchesOf } from '../src/factory-model.js';
import { stepMessage } from '../src/factory-prompts.js';
import { standard, branched } from './factory-fixtures.mjs';

let failed = 0;
const ok = (c, l) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l); if (!c) failed++; };
const clone = (o) => JSON.parse(JSON.stringify(o));
const example = () => layoutFactory(branched());
const draw = (f) => C.toFlow(f, { validation: validateFactory(f), selection: null, run: null, readOnly: false });
const W = 230, H = 110;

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

/** The frames the Director's Finish line to End would cross: the whole column between the two nodes is looked at. */
function crossed(f) {
  const dir = f.nodes.find(n => n.type === 'manager' && !n.employeeId), end = f.nodes.find(n => n.type === 'end');
  const x0 = Math.min(dir.position.x, end.position.x), x1 = Math.max(dir.position.x, end.position.x) + W;
  const y0 = dir.position.y + H, y1 = end.position.y;
  return draw(f).nodes.filter(n => n.type === 'frame' && n.position.x < x1 && n.position.x + n.width > x0 && n.position.y < y1 && n.position.y + n.height > y0).map(n => n.data.title);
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
  // F64: Start, the Director and End stand in a column of their own between the branches.
  const dir = f.nodes.find(n => n.id === 'dir'), end = f.nodes.find(n => n.id === 'end');
  ok(dir.position.x === end.position.x && end.position.y > dir.position.y && crossed(f).length === 0, 'layout: the Director\'s Finish line runs straight down to End and crosses no frame' + (crossed(f).length ? ': through ' + crossed(f).join(', ') : ''));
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
  ok(deps.get('uia').parent === 'lead' && deps.get('lead').parent === '' && deps.get('uia').own.size === 0 && deps.get('lead').members.has('uia'), 'make a manager: someone inside a manager\'s department becomes a department inside it, never around it');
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
  const dirX = t3.nodes.find(n => n.id === 'dir').position.x;
  ok(crossed(t3).length === 0 && t3.nodes.find(n => n.id === 'lead').position.x < dirX && t3.nodes.find(n => n.id === 'wa').position.x > dirX, 'tidy: the Director stands between its two departments, its Finish line to End clear of both');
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
  ok(w && /"Mobile lead" has nowhere to go for its Finish/.test(w.message) && /to its own manager/.test(w.fix) && !/next step/.test(w.fix), 'validator: a manager\'s node without a label is named by its person, and its Finish goes to its own manager');
  const g = branched(); g.nodes.find(n => n.id === 'api').label = ''; g.nodes.push({ id: 'lonely', type: 'employee', employeeId: '', label: '' });
  const msgs = validateFactory(g).errors.map(e => e.message).join(' | ');
  ok(/"A step" has no employee assigned|"A step" can never be reached/.test(msgs) && !/"employee"|"manager"/.test(msgs), 'validator: a step without label or person is "A step", never the stored type');
}

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
