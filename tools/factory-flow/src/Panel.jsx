// The editor's side panel for a person (3.3.4): the Director, a manager or an
// employee, with Auto-compact (3.3.5), Finish goes to (3.3.6), the branches,
// the tools as chips; the Issues list (3.3.7); and the left column's
// "Add to the flow" and Team (3.3.2). All on the design system's pieces.
import { useState, useRef, useEffect } from 'react';
import { genId, MANAGER_ID, PERMISSION_PRESETS, branchesOf, branchTree, shownName, shownPersona, shownLabel } from '../../../src/factory-model.js';
import { makeManager, unmakeManager, cannotUnmanage, modelOptions, isManagerNode, departments, homeOf, finishTargets, finishWords, stepName, teamGroups, palettePeople, freeSpot } from './convert.js';
import { SkillText, ListField, RunsOnField } from './fields.jsx';
import { useHeld, HELD_WHY, PanelBody } from './held.jsx';
import { Icon } from './icons.jsx';
import { PERSONAS } from './personas.js';
import { cx, Btn, IB, Seg, Sect, Field, TextField, MenuField, SelectField, Pill, Alert, LRow, useMenu, PanelHead, copyJson } from './ui.jsx';

export const DRAG_TYPE = 'application/x-crundi-factory-node';
const EDIT_TOOLS = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'];
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);

/** 400000 -> "400k", 1000000 -> "1M". */
export { AUTOCOMPACT_DEFAULT, modelWindow, compactSizes } from './convert.js';
import { compactSizes } from './convert.js';

export function tokensShort(n) {
  if (!n) return 'Auto';
  if (n >= 1000000 && n % 1000000 === 0) return n / 1000000 + 'M';
  if (n >= 1000000) return (n / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
  return Math.round(n / 1000) + 'k';
}

export function modelLabel(model, effort = '') {
  const m = model ? (modelOptions(model).find(o => o.value === model)?.label || model) : 'Default model';
  return effort ? m + ', ' + effort : m;
}

export function newEmployee(template, f, skills = null) {
  const t = template ? PERSONAS.find(p => p.key === template) : null;
  let name = t ? t.name : 'New employee';
  let n = 2;
  while (f.roster.some(r => r.name.toLowerCase() === name.toLowerCase())) name = (t ? t.name : 'New employee') + ' ' + n++;
  return { id: genId('emp_'), name, persona: t ? t.persona : '', model: '', effort: '', memory: t ? t.memory : 'keep', tools: { allow: [], deny: t ? [...t.deny] : [] }, skills: t ? t.skills.filter(k => !skills || skills.some(x => x.name === k)) : [], presets: t && t.presets ? [...t.presets] : [] };
}

/** The persona templates and Blank, as a menu's rows. */
export const personaItems = () => [...PERSONAS.map(p => ({ id: p.key, title: p.name, desc: p.persona.slice(0, 90) + (p.persona.length > 90 ? '…' : ''), icon: 'user' })), { sep: true }, { id: '', title: 'Blank', icon: 'plus' }];

/** Where a person works: the department's manager node ('' for the Director's own) and its name. */
function homeOfPerson(f, rosterId) {
  if (rosterId === MANAGER_ID) return { dept: '', name: "Director's department", parent: '' };
  const deps = departments(f);
  const own = f.nodes.find(n => isManagerNode(n) && n.employeeId === rosterId);
  const step = own || f.nodes.find(n => n.type === 'employee' && n.employeeId === rosterId);
  if (!step) return { dept: null, name: 'Not in the flow', parent: '' };
  const tree = branchTree(f);
  if (own) {
    const m = tree.managers.get(own.id);
    const parent = m && m.parent ? m.parent : '';
    return { dept: own.id, parent, name: '' };
  }
  const home = homeOf(deps, step.id);
  return { dept: home, parent: home || (tree.director || ''), name: home ? deptNameOf(f, home) : "Director's department" };
}

function deptNameOf(f, nodeId) {
  const M = f.nodes.find(n => n.id === nodeId);
  const p = M && f.roster.find(r => r.id === M.employeeId);
  return p ? (p.department || shownName(p) || 'Department') : 'Department';
}

/**
 * The person panel. rosterId: who; nodeId: the manager node selected (if
 * any). ctx: { mutate, skills, workers, canBranch, onward, caps, sizes,
 * windows, issuesByEmployee, nodeIssues, select, onRemove, onClose, flash, secretsGiven }.
 */
// Set by Reports to: the panel it opens takes the focus (F251).
let jumped = false;
export function PersonPanel({ f, rosterId, ctx }) {
  const r = f.roster.find(x => x.id === rosterId);
  const pane = useRef(null);
  // The focus goes on to the same field of the person it opened, else to their name (not by touch: it would open the keyboard).
  useEffect(() => {
    if (!jumped || !pane.current) return;
    jumped = false;
    const touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    const el = pane.current.querySelector('.ff-reports:not(:disabled)') || (touch ? null : pane.current.querySelector('.ff-pbody input'));
    if (el) el.focus();
  }, []);
  const [menu, openMenu] = useMenu();
  const [more, setMore] = useState(false);
  if (!r) return null;
  const { mutate, skills, workers, canBranch, onward, caps } = ctx;
  const set = (fn, key) => mutate(d => { const e = d.roster.find(x => x.id === r.id); if (e) fn(e, d); }, key);
  const isDirector = r.id === MANAGER_ID;
  const node = isDirector ? f.nodes.find(n => n.type === 'manager' && !n.employeeId) : f.nodes.find(n => isManagerNode(n) && n.employeeId === r.id);
  const manages = !isDirector && r.role === 'manager';
  const whyNot = manages ? cannotUnmanage(f, r.id) : '';
  const home = homeOfPerson(f, r.id);
  const dept = manages ? (r.department || shownName(r) || 'Department') : '';
  const role = isDirector ? 'Director' : manages ? 'Manager of ' + dept : home.dept === null ? 'Employee, not in the flow' : 'Employee';
  const steps = f.nodes.filter(n => (n.type === 'employee' || n.type === 'manager') && n.employeeId === r.id).length;
  const canEdit = !EDIT_TOOLS.some(t => r.tools.deny.includes(t));
  const canRun = !r.tools.deny.includes('Bash');
  const issues = [...(ctx.issuesByEmployee.get(r.id) || []), ...(node ? ctx.nodeIssues.get(node.id) || [] : [])];
  const hasCompact = Array.isArray(caps) && caps.includes('factory-autocompact');
  const acNow = r.autocompact === 'auto' || r.autocompact == null || r.autocompact === '' ? 0 : +r.autocompact || 0;
  const ml = modelLabel(r.model);
  const parentNode = home.parent ? f.nodes.find(n => n.id === home.parent) : null;
  const parentName = parentNode ? (parentNode.employeeId ? stepName(f, parentNode) : 'Director') : '';

  const modelMenu = (el, key) => openMenu(el, {
    typed: key && key.length === 1 ? key : '',
    title: 'Model', label: 'Model and effort',
    items: [
      ...modelOptions(r.model).map(o => ({ id: 'm:' + o.value, title: o.value ? o.label : 'Default', desc: o.value ? '' : 'The machine\'s default model', checked: (r.model || '') === o.value })),
      { sep: true },
      ...[{ value: '', label: 'Default effort' }, ...EFFORTS.map(x => ({ value: x, label: x[0].toUpperCase() + x.slice(1) + ' effort' }))].map(o => ({ id: 'e:' + o.value, title: o.label, checked: (r.effort || '') === o.value })),
    ],
    onPick: (it) => { const v = it.id.slice(2); if (it.id[0] === 'm') set(e => { e.model = v; }); else set(e => { e.effort = v; }); },
  });
  const compactMenu = (el, key) => openMenu(el, {
    typed: key && key.length === 1 ? key : '',
    title: 'Auto-compact', desc: 'For this person\'s chats in this factory', note: 'Applies from this person\'s next start in a run',
    items: [{ id: 'auto', title: 'Auto', desc: 'Claude Code\'s own setting', checked: !acNow }, ...compactSizes(ctx.sizes, ctx.windows, r.model, acNow || null).map(n => ({ id: String(n), title: tokensShort(n), value: n.toLocaleString('en-US') + ' tokens', checked: acNow === n }))],
    onPick: (it) => set(e => { e.autocompact = it.id === 'auto' ? 'auto' : +it.id; }),
  });
  const presetsOn = new Set([...(r.presets || []), ...f.settings.presets]);
  const addMenu = (el) => openMenu(el, {
    title: 'Add a tool', desc: 'What this person may also do without asking',
    items: [
      ...(canEdit ? [] : [{ id: 'files', title: 'Files', desc: 'Can edit files', icon: 'file' }]),
      ...(canRun ? [] : [{ id: 'bash', title: 'Commands', desc: 'Can run commands (each one still asks, unless a rule allows it)', icon: 'terminal' }]),
      ...(f.settings.teamMode === 'bypass' || isDirector ? [] : Object.entries(PERMISSION_PRESETS).filter(([k]) => !presetsOn.has(k)).map(([k, p]) => ({ id: 'p:' + k, title: p.label, icon: 'shield' }))),
      { sep: true },
      { id: 'more', title: 'More tool rules', desc: 'Claude Code rules this person is always or never allowed', icon: 'settings' },
    ],
    onPick: (it) => {
      if (it.id === 'files') set(e => { e.tools.deny = e.tools.deny.filter(t => !EDIT_TOOLS.includes(t)); });
      else if (it.id === 'bash') set(e => { e.tools.deny = e.tools.deny.filter(t => t !== 'Bash'); });
      else if (it.id === 'more') setMore(true);
      else if (it.id.startsWith('p:')) { const k = it.id.slice(2); set(e => { e.presets = [...new Set([...(e.presets || []), k])]; }); }
    },
  });

  return (
    <div ref={pane} className="ff-pane">
      <PanelHead icon={isDirector || manages ? 'crown' : 'user'} roleTone={isDirector ? 'warn' : manages ? 'accent' : 'muted'} name={shownName(r) || 'Unnamed'} role={role}
        onCopy={() => copyJson(node ? { person: r, node } : r, ctx.flash)} onDelete={isDirector ? null : () => ctx.onRemove(r.id)} deleteLabel="Remove from the team" onClose={ctx.onClose} />
      <PanelBody>
        {issues.map((it, i) => <Alert key={i} tone={it.level === 'warning' ? 'warn' : 'bad'}>{it.message}{it.fix ? ' ' + it.fix : ''}</Alert>)}
        <Field label="Name"><TextField value={shownName(r)} onChange={v => set(e => { e.name = v; }, 'rn:' + r.id)} /></Field>
        {node && (
          <Field label="Label" hint="Shown on the canvas; also how the team refers to this step">
            <TextField value={node.label ? shownLabel(node) : ''} placeholder={isDirector ? 'Director' : shownName(r) || 'Manager'} onChange={v => mutate(d => { const n = d.nodes.find(x => x.id === node.id); if (n) n.label = v; }, 'label:' + node.id)} />
          </Field>
        )}
        {!isDirector && canBranch && (
          <Field label="Role" hint={manages ? 'Has its own department and branches' + (whyNot ? '. Switching back is refused while ' + dept + ' holds any: ' + whyNot + '.' : '') : 'A manager runs a department: branches that start at its node and come back to it'}>
            <Seg full label="Role" value={manages ? 'manager' : 'employee'} items={[{ id: 'employee', label: 'Employee', icon: 'user' }, { id: 'manager', label: 'Manager', icon: 'crown', disabled: false }]}
              onChange={v => { if (v === 'manager') mutate(d => makeManager(d, r.id, genId)); else if (!whyNot) mutate(d => unmakeManager(d, r.id)); else ctx.flash('To switch the manager role off: ' + whyNot); }} />
          </Field>
        )}
        {!isDirector && !canBranch && manages && <Alert tone="warn">This server does not support managers and branches</Alert>}
        {!isDirector && (
          <div className="ff-grid2">
            <Field label="Department">
              {manages ? <TextField value={r.department || ''} placeholder={shownName(r) || 'Department'} onChange={v => set(e => { e.department = v.slice(0, 80); }, 'rd:' + r.id)} />
                : <TextField value={home.name} readOnly onChange={() => {}} className="ff-field--ro" />}
            </Field>
            <Field label="Reports to">
              <MenuField icon={parentNode ? 'crown' : ''} value={parentName || 'Nobody yet'} label="Reports to" disabled={!parentNode} keys={false}
                onOpen={() => { if (!parentNode) return; jumped = true; ctx.select(parentNode.employeeId ? { kind: 'person', id: parentNode.employeeId, nodeId: parentNode.id } : { kind: 'person', id: MANAGER_ID }); }} className="ff-reports" />
            </Field>
          </div>
        )}
        <Field label="Persona" hint="Who they are and how they work. They read it and act as it says. /skill-name names a skill they should use.">
          <SkillText skills={skills} rows={4} value={shownPersona(r.persona)} onChange={v => set(e => { e.persona = v; }, 'rp:' + r.id)} />
        </Field>
        <div className={isDirector ? '' : 'ff-grid2'}>
          <Field label="Model"><MenuField value={modelLabel(r.model, r.effort)} label="Model and effort" onOpen={modelMenu} /></Field>
          {!isDirector && (
            <Field label="Memory">
              <Seg full label="Memory" value={r.memory === 'fresh' ? 'fresh' : 'keep'} items={[{ id: 'keep', label: 'Keep' }, { id: 'fresh', label: 'Fresh' }]} onChange={v => set(e => { e.memory = v; })} />
            </Field>
          )}
        </div>
        {!isDirector && <p className="ff-hint ff-hint--tight">{manages ? 'Keep is recommended for managers: it holds the context of the department' : r.memory === 'fresh' ? 'A new session each time: useful for reviewers, who should look with fresh eyes' : 'One session for the whole run: they remember earlier steps'}</p>}
        <Field label="Auto-compact" hint={caps && !hasCompact ? 'This server does not support it' : 'When this person\'s chat compacts its conversation. Auto uses Claude Code\'s setting for ' + (r.model ? ml : 'the default model') + '.'}>
          <MenuField value={tokensShort(acNow)} mono={!!acNow} label="Auto-compact" disabled={!hasCompact} onOpen={compactMenu} />
        </Field>
        {!isDirector && (
          <Field label="Tools">
            <div className="ff-chips">
              <Pill icon="file" kind={canEdit ? '' : 'off'} title={canEdit ? 'Can edit files. Tap to take it away.' : 'Cannot edit files. Tap to allow it.'} pressed={canEdit}
                onClick={() => set(e => { e.tools.deny = canEdit ? [...new Set([...e.tools.deny, ...EDIT_TOOLS])] : e.tools.deny.filter(t => !EDIT_TOOLS.includes(t)); })}>Files</Pill>
              <Pill icon="terminal" kind={canRun ? '' : 'off'} title={canRun ? 'Can run commands (each asks unless a rule allows it). Tap to take it away.' : 'Cannot run commands. Tap to allow it.'} pressed={canRun}
                onClick={() => set(e => { e.tools.deny = canRun ? [...new Set([...e.tools.deny, 'Bash'])] : e.tools.deny.filter(t => t !== 'Bash'); })}>Commands</Pill>
              <Pill icon="key" kind={(f.settings.secrets || []).length ? '' : 'off'} title={(f.settings.secrets || []).length ? 'The run\'s secrets: this person asks the Director first. Chosen in the factory\'s settings.' : 'No secrets given to this factory (its settings)'}>Secrets</Pill>
              {f.settings.teamMode !== 'bypass' && Object.entries(PERMISSION_PRESETS).filter(([k]) => presetsOn.has(k)).map(([k, p]) => {
                const everyone = f.settings.presets.includes(k);
                return <Pill key={k} icon="shield" title={everyone ? 'Everyone has this (the factory\'s settings)' : 'Tap to take it away'} onClick={everyone ? null : () => set(e => { e.presets = (e.presets || []).filter(x => x !== k); })}>{p.label}{everyone ? '' : <Icon name="x" size={11} className="ds-pill__x" />}</Pill>;
              })}
              <Pill icon="plus" kind="dash" onClick={addMenu} title="Add a tool, a permission or a rule">Add</Pill>
            </div>
          </Field>
        )}
        {node && canBranch && <BranchRows f={f} node={node} ctx={ctx} />}
        {node && manages && onward && <FinishRow f={f} node={node} ctx={ctx} openMenu={openMenu} />}
        <Sect title="More" open={more} onToggle={() => setMore(!more)} />
        {more && (
          <div className="ff-more-body">
            <RunsOnField value={r.runsOn || ''} workers={workers} listId={'ff-pcs-' + r.id}
              hint={isDirector ? 'Empty: this server. On a PC, the run pauses while that PC is offline.' : 'Empty: this server. On a PC, their steps wait while it is offline; a step can name its own.'}
              onChange={v => set(e => { e.runsOn = v.slice(0, 80); }, 'ro:' + r.id)} />
            {node && (
              <RunsOnField label="This step runs on" value={node.runsOn || ''} workers={workers} listId={'ff-pcs-n-' + node.id}
                placeholder={r.runsOn ? 'As the person: ' + r.runsOn : 'As the person: this server'}
                hint="Leave empty to run where the person runs (above). A worker PC's name runs this step there."
                onChange={v => mutate(d => { const n = d.nodes.find(x => x.id === node.id); if (n) n.runsOn = v.slice(0, 80); }, 'nro:' + node.id)} />
            )}
            <Field label="Pinned skills" hint="Comma separated. Same as naming them in the persona.">
              <ListField slash value={r.skills} placeholder="frontend-design, run" onChange={v => set(e => { e.skills = v; }, 'rs:' + r.id)} />
            </Field>
            {!isDirector && (
              <>
                <Field label="Always allowed (this person only)" hint="Claude Code rules, comma separated, e.g. Bash(npm test:*)">
                  <ListField mono value={r.tools.allow} onChange={v => set(e => { e.tools.allow = v; }, 'ta:' + r.id)} />
                </Field>
                <Field label="Never allowed">
                  <ListField mono value={r.tools.deny} onChange={v => set(e => { e.tools.deny = v; }, 'td:' + r.id)} />
                </Field>
              </>
            )}
            {node && node.employeeId && <ManagerSeat f={f} node={node} mutate={mutate} />}
            <p className="ff-hint">{isDirector ? 'The Director runs the whole factory' : 'In ' + plural(steps, 'step', 'steps') + ' of the flow'}</p>
          </div>
        )}
      </PanelBody>
      {menu}
    </div>
  );
}

/** Who sits on a manager's node (today's "Who manages here"). */
function ManagerSeat({ f, node, mutate }) {
  const choices = f.roster.filter(r => r.id !== MANAGER_ID && !f.nodes.some(n => isManagerNode(n) && n.id !== node.id && n.employeeId === r.id));
  return (
    <Field label="Who manages here" hint="A manager sits on one node; its branches start here and come back here">
      <SelectField label="Who manages here" value={node.employeeId || ''} placeholder="Choose who manages here"
        options={choices.map(r => ({ value: r.id, label: (r.name || 'Unnamed') + (r.role === 'manager' ? '' : ' (becomes a manager)') }))}
        onChange={v => {
          if (!v) return;
          mutate(d => {
            const n = d.nodes.find(x => x.id === node.id);
            if (!n) return;
            const prev = n.employeeId;
            n.employeeId = v;
            makeManager(d, v, genId);
            const p = prev && prev !== v ? d.roster.find(x => x.id === prev) : null;
            if (p && !d.nodes.some(x => isManagerNode(x) && x.employeeId === prev)) { delete p.role; delete p.department; }
          });
        }} />
    </Field>
  );
}

/** Add a branch to a manager's node (the panel's button and the left column's row). */
export function addBranch(d, nodeId) {
  const n = d.nodes.find(x => x.id === nodeId);
  if (!n) return;
  const b = { id: genId('b_'), name: 'Branch ' + (branchesOf(n).length + 1) };
  // The first branch takes over what the node's one way out led to.
  if (!branchesOf(n).length) for (const e of d.edges) if (e.source === n.id && e.kind !== 'note' && e.sourceHandle === 'out') e.sourceHandle = b.id;
  n.branches = [...branchesOf(n), b];
}

/** A manager's branches (3.3.4): rows with their people and loop limit; rename, remove, add. */
function BranchRows({ f, node, ctx }) {
  const { mutate } = ctx;
  const list = branchesOf(node);
  const [edit, setEdit] = useState('');
  const held = useHeld();
  const tree = branchTree(f);
  const m = tree.managers.get(node.id);
  const info = (b) => {
    const br = m && m.branches.find(x => x.id === b.id);
    const ids = br ? br.nodes.filter(id => { const at = tree.nodeBranch.get(id); return at && at.home === node.id; }) : [];
    const people = new Set(ids.map(id => f.nodes.find(n => n.id === id)).filter(n => n && (n.type === 'employee' || n.type === 'manager')).map(n => n.employeeId).filter(Boolean));
    const loops = f.edges.filter(e => e.kind === 'flow' && ids.includes(e.source) && e.maxRounds > 0).map(e => e.maxRounds);
    let bad = '';
    for (const id of ids) for (const it of ctx.nodeIssues.get(id) || []) if (!bad && it.level !== 'warning' && /branch/i.test(it.message)) bad = it.message;
    return { edgeId: br ? br.edgeId : '', text: bad || [plural(people.size, 'person', 'people'), loops.length ? 'loop max ' + Math.max(...loops) : ''].filter(Boolean).join(', '), bad: !!bad };
  };
  const set = (fn) => mutate(d => { const n = d.nodes.find(x => x.id === node.id); if (n) fn(n, d); }, 'br:' + node.id);
  const remove = (id) => mutate(d => {
    const n = d.nodes.find(x => x.id === node.id);
    const left = branchesOf(n).filter(b => b.id !== id);
    // The last branch gone: what it led to is the node's one way out again.
    if (!left.length) { for (const e of d.edges) if (e.source === n.id && e.sourceHandle === id) e.sourceHandle = 'out'; delete n.branches; }
    else { d.edges = d.edges.filter(e => !(e.source === n.id && e.sourceHandle === id)); n.branches = left; }
  });
  return (
    <div className="ff-f">
      <span className="ds-label">Branches <span className="ds-sect__n">{list.length}</span></span>
      {!list.length && <p className="ff-hint">None: this node has one way out. Add branches to run several lines of work at the same time, each coming back here.</p>}
      <div className="ff-brows">
        {list.map(b => {
          const x = info(b);
          return (
            <div key={b.id} className="ff-brow">
              <Icon name="branch" size={13} />
              {edit === b.id && !held
                ? <input className="ff-brow__in" autoFocus value={b.name} onChange={e => { const v = e.target.value; set(n => { n.branches = branchesOf(n).map(y => y.id === b.id ? { ...y, name: v } : y); }); }} onBlur={() => setEdit('')} onKeyDown={e => { if (e.key === 'Enter' || e.key === 'Escape') setEdit(''); }} />
                : <button type="button" className="ff-brow__name" title="Select the branch's first connection" onClick={() => x.edgeId && ctx.select({ kind: 'edge', id: x.edgeId })}>{b.name || 'Branch'}</button>}
              <span className={cx('ff-brow__rt', x.bad && 'is-bad')}>{x.text}</span>
              <IB row icon="pencil" label="Rename" onClick={() => setEdit(b.id)} />
              <IB row icon="x" label="Remove the branch" onClick={() => remove(b.id)} />
            </div>
          );
        })}
      </div>
      <p className="ff-hint">{list.length ? 'Each branch is an output of this node: connect it to the branch\'s first step, and the last step back to this node. Branches run at the same time, each its own loop; ' + (node.employeeId ? 'only this node\'s Finish leaves the department.' : 'the Director\'s Finish ends the run.') : ''}</p>
      <Btn v="ghost" sm icon="plus" onClick={() => mutate(d => addBranch(d, node.id))}>Add a branch</Btn>
    </div>
  );
}

/** Finish goes to (3.3.6): where a manager's Finish leads, and a step added after it. */
function FinishRow({ f, node, ctx, openMenu }) {
  const { mutate } = ctx;
  const w = finishWords(f, node.id);
  const targets = [...finishTargets(f, node.id, { onward: true })];
  const pick = (id) => mutate(d => {
    const e = d.edges.find(x => x.kind !== 'note' && x.source === node.id && x.sourceHandle === 'finish');
    if (e) e.target = id;
    else d.edges.push({ id: genId('e_'), kind: 'flow', source: node.id, sourceHandle: 'finish', target: id, requireNote: false, noteLabel: '', maxRounds: 0 });
  });
  const addAfter = () => {
    let added = '';
    mutate(d => {
      const e = d.edges.find(x => x.kind !== 'note' && x.source === node.id && x.sourceHandle === 'finish');
      const M = d.nodes.find(x => x.id === node.id);
      const id = genId('n_');
      added = id;
      d.nodes.push({ id, type: 'employee', employeeId: '', label: '', position: freeSpot(d.nodes, { x: M.position.x, y: M.position.y + 160 }) });
      if (e) { d.edges.push({ id: genId('e_'), kind: 'flow', source: id, sourceHandle: 'out', target: e.target, requireNote: false, noteLabel: '', maxRounds: 0 }); e.target = id; }
      else d.edges.push({ id: genId('e_'), kind: 'flow', source: node.id, sourceHandle: 'finish', target: id, requireNote: false, noteLabel: '', maxRounds: 0 });
    });
    if (added) ctx.select({ kind: 'node', id: added });
  };
  const open = (el, key) => openMenu(el, {
    typed: key && key.length === 1 ? key : '',
    title: 'Finish goes to', desc: 'Its parent, or a step of the parent\'s branch',
    items: [...targets.map(id => { const n = f.nodes.find(x => x.id === id); return { id, title: n && !n.employeeId && n.type === 'manager' ? 'Director' : stepName(f, n), icon: n && n.type === 'manager' ? 'crown' : n && n.type === 'decision' ? 'decide' : 'user', checked: w.target === id }; }), { sep: true }, { id: '+', title: 'Add a step after the Finish', icon: 'plus' }],
    onPick: (it) => { if (it.id === '+') addAfter(); else pick(it.id); },
  });
  return (
    <Field label="Finish goes to" hint="The branch carries on after the Finish and still ends at the Director">
      <MenuField value={w.text} label="Finish goes to" onOpen={open} className="ff-finish" />
    </Field>
  );
}

/** The Issues list (3.3.7): in the side panel's place, a sheet on the phone. */
export function IssuesPanel({ validation, onPick, onClose }) {
  const all = [...validation.errors.map(x => ({ ...x, level: 'error' })), ...validation.warnings.map(x => ({ ...x, level: 'warning' }))];
  return (
    <div className="ff-pane">
      <PanelHead icon={validation.ok ? 'check' : 'alert-circle'} roleTone={validation.ok ? 'ok' : 'bad'} name={validation.ok ? 'Ready to run' : validation.errors.length + ' to fix'} onClose={onClose} />
      <div className="ff-pbody">
        {validation.ok && !all.length && <p className="ff-hint">Every path can finish, every loop has a limit, every answer is wired</p>}
        {validation.ok && all.length > 0 && <p className="ff-hint">It can run. The warnings below are worth a look.</p>}
        {!validation.ok && <p className="ff-hint">It is saved as a draft and cannot run until these are fixed. Tap one to go to it.</p>}
        <div className="ff-lrows">
          {all.map((it, i) => (
            <LRow key={i} lead={<Icon name={it.level === 'warning' ? 'alert-triangle' : 'alert-circle'} size={14} className={it.level === 'warning' ? 'ff-tone-warn' : 'ff-tone-bad'} />}
              name={it.message} sub={it.fix || ''} onClick={() => onPick(it)} />
          ))}
        </div>
        <p className="ff-hint ff-closing">Checked by the server each time the factory saves</p>
      </div>
    </div>
  );
}

const ADD_ROWS = [
  { kind: 'employee:', icon: 'user', label: 'Step' },
  { kind: 'decision', icon: 'decide', label: 'Decision' },
  { kind: 'branch', icon: 'branch', label: 'Branch', right: 'Manager only' },
  { kind: 'join', icon: 'join', label: 'Join' },
  { kind: 'wait', icon: 'wait', label: 'Wait' },
  { kind: 'ask', icon: 'ask', label: 'Ask me' },
  { kind: 'note', icon: 'note', label: 'Note' },
];

/** The kind a person is dragged in as: a manager with no node yet is placed as its manager node. */
export function personKind(f, r) {
  const hasNode = f.nodes.some(n => n.type === 'manager' && n.employeeId === r.id);
  return (r.role === 'manager' && !hasNode ? 'manager:' : 'employee:') + r.id;
}

/**
 * The left column (3.3.2): Add to the flow, then the Team by department.
 * selNode: the node selected (Branch and Note need one); onAdd(kind);
 * onBranch(); onNote(targetNodeId); onPerson(rosterId); onAddPerson(template).
 * dry: a Dry run is on, which adds nothing: all of it is greyed and says so.
 */
export function LeftColumn({ f, selNode, selPerson, onAdd, onBranch, onNote, onPerson, onAddPerson, errorsByEmployee, canBranch, dry = false }) {
  const [menu, openMenu] = useMenu();
  const [fold, setFold] = useState(() => new Set());
  const [shut, setShut] = useState({ add: false, team: false });
  const drag = (e, kind) => { e.dataTransfer.setData(DRAG_TYPE, kind); e.dataTransfer.effectAllowed = 'move'; };
  const isAgent = (n) => n && (n.type === 'employee' || n.type === 'manager');
  const branchOk = canBranch && selNode && selNode.type === 'manager';
  const noteOk = isAgent(selNode);
  const dryWhy = dry ? HELD_WHY : '';
  const why = (k) => dryWhy ? dryWhy : k === 'branch' ? (!canBranch ? 'This server does not support managers and branches' : branchOk ? '' : 'Select a manager or the Director first') : k === 'note' ? (noteOk ? '' : 'Select a person\'s step first: the note starts there') : '';
  const click = (row, el) => {
    if (why(row.kind)) return;
    if (row.kind === 'decision') return openMenu(el, { title: 'Decision', items: [{ id: 'decision:yesno', title: 'Yes or no', icon: 'decide' }, { id: 'decision:one', title: 'Pick one', icon: 'decide' }, { id: 'decision:many', title: 'Pick any', desc: 'Runs them in parallel; comes with its Join', icon: 'decide' }], onPick: it => onAdd(it.id) });
    if (row.kind === 'branch') return onBranch();
    if (row.kind === 'note') {
      const others = f.nodes.filter(n => isAgent(n) && n.id !== selNode.id);
      return openMenu(el, { title: 'Leave a note for', desc: 'A note waits in their inbox until the flow reaches them', items: others.length ? others.map(n => ({ id: n.id, title: stepName(f, n), icon: n.type === 'manager' ? 'crown' : 'user' })) : [{ id: '', title: 'No one else in the flow yet', disabled: true }], onPick: it => it.id && onNote(it.id) });
    }
    onAdd(row.kind);
  };
  const groups = teamGroups(f);
  const people = new Set(palettePeople(f).map(r => r.id));
  return (
    <div className="ff-left-in">
      {dry && <p className="ff-hint ff-left__why" role="status">Nothing can be added during a dry run. End it first.</p>}
      <Sect title="Add to the flow" open={!shut.add} onToggle={() => setShut(s => ({ ...s, add: !s.add }))} />
      {!shut.add && (
        <div className="ff-addrows">
          {ADD_ROWS.map(row => {
            const w = why(row.kind);
            const dragKind = row.kind === 'decision' ? 'decision:yesno' : row.kind;
            const canDrag = !w && row.kind !== 'branch' && row.kind !== 'note';
            return (
              <button key={row.kind} type="button" className={cx('ds-row', 'ds-row--click', 'ff-addrow', w && 'is-unavailable')} aria-disabled={w ? 'true' : undefined} title={w || (canDrag ? 'Drag onto the canvas, or tap to add' : '')}
                draggable={canDrag} onDragStart={canDrag ? (e) => drag(e, dragKind) : undefined} onClick={(e) => click(row, e.currentTarget)}>
                <Icon name={row.icon} size={14} /><span className="ds-row__name">{row.label}</span>
                {row.right ? <span className="ds-row__value">{row.right}</span> : null}
              </button>
            );
          })}
        </div>
      )}
      <Sect title="Team" n={f.roster.length} open={!shut.team} onToggle={() => setShut(s => ({ ...s, team: !s.team }))} className="ff-team-head" />
      {!shut.team && (
        <div className="ff-team" role="tree" aria-label="Team">
          {groups.map(g => (
            <div key={g.id || 'dir'} role="group">
              <button type="button" className="ff-team__g" aria-expanded={!fold.has(g.id)} onClick={() => setFold(s => { const n = new Set(s); if (n.has(g.id)) n.delete(g.id); else n.add(g.id); return n; })}>
                <Icon name="chevron-down" size={12} className="ff-team__chev" /><span className="ff-team__gn">{g.name}</span><span className="ff-team__n">{g.people.length}</span>
              </button>
              {!fold.has(g.id) && g.people.map(p => {
                const r = f.roster.find(x => x.id === p.id);
                const draggable = !dry && people.has(p.id);
                return (
                  <button key={p.id} type="button" role="treeitem" className={cx('ff-team__p', selPerson === p.id && 'is-sel')} draggable={draggable}
                    onDragStart={draggable ? (e) => drag(e, personKind(f, r)) : undefined} onClick={() => onPerson(p.id)} title={draggable ? 'Tap to open; drag onto the canvas to add a step for them' : ''}>
                    <Icon name={p.role === 'employee' ? 'user' : 'crown'} size={12} className={p.role === 'director' ? 'ff-tone-warn' : p.role === 'manager' ? 'ff-tone-accent' : ''} />
                    <span className="ff-team__pn">{p.name}</span>
                    {(errorsByEmployee.get(p.id) || []).some(x => x.level !== 'warning') ? <span className="ff-team__err" aria-label="Has an error" /> : null}
                  </button>
                );
              })}
            </div>
          ))}
          <Btn v="ghost" sm icon="plus" className="ff-team__add" disabled={dry} title={dryWhy} onClick={(e) => openMenu(e.currentTarget, { title: 'Add a person', desc: 'Templates are starting points: change the persona however you like', items: personaItems(), onPick: it => onAddPerson(it.id || null) })}>Add a person</Btn>
        </div>
      )}
      {menu}
    </div>
  );
}
