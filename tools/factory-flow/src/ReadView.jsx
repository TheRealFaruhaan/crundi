// The phone's read view of a factory (3.3.8, O1): the definition as a tree,
// the Team, the Issues, and "Edit the flow" for the canvas editor.
import { useState, useMemo } from 'react';
import { MANAGER_ID, shownName } from '../../../src/factory-model.js';
import { definitionTree, teamGroups, departments } from './convert.js';
import { Icon } from './icons.jsx';
import { modelLabel } from './Panel.jsx';
import { Btn, IB, Sect, Tree, LRow, IssuesPill } from './ui.jsx';

const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);

export function ReadView({ f, tree = null, validation, version = 0, saveState, onMore, onClose, onEdit, onPick, onPerson, onStep }) {
  // The server's rows as they come (F24); the bundle's own only without them (an older server, an edit not saved yet).
  const own = useMemo(() => (tree ? null : definitionTree(f)), [f, tree]);
  const rows = tree || own;
  // The raised band is behind a department's rows, under its head, as Android draws it (F24).
  const kindOf = useMemo(() => new Map(rows.map(r => [r.id, r.kind])), [rows]);
  const groups = useMemo(() => teamGroups(f), [f]);
  const depts = useMemo(() => departments(f).size, [f]);
  const [fold, setFold] = useState(() => new Set());
  const [open, setOpen] = useState(() => new Set(['tree', 'team']));
  const tg = (id) => setOpen(o => { const x = new Set(o); if (x.has(id)) x.delete(id); else x.add(id); return x; });
  const all = [...validation.errors.map(x => ({ ...x, level: 'error' })), ...validation.warnings.map(x => ({ ...x, level: 'warning' }))];
  const steps = f.nodes.filter(n => n.type !== 'start' && n.type !== 'end').length;
  const line = [depts ? plural(depts, 'department', 'departments') : '', plural(f.roster.length, 'person', 'people'), plural(steps, 'step', 'steps')].filter(Boolean).join(', ');
  // The version once saved, as the old factory page had it (F182, Android F179).
  const lineV = version ? line + ' \u00b7 version ' + version : line;
  const nErr = validation.errors.length, nWarn = validation.warnings.length;
  const showIssues = () => setOpen(o => { const x = new Set(o); x.add('issues'); return x; });
  return (
    <div className="ff-read">
      <div className="ds-ph ff-read__head">
        <span className="ds-ph__ic"><Icon name="factory" size={15} /></span>
        <span className="ds-ph__title">{f.name || 'Untitled factory'}</span>
        <span className="ds-ph__sp" />
        <span className="ds-ph__tools">
          <IB icon="more" label="More" onClick={(e) => onMore(e.currentTarget)} />
          {onClose ? <IB icon="x" label="Close" onClick={onClose} /> : null}
        </span>
      </div>
      <div className="ff-read__body">
        <p className="ff-read__line">{lineV}<span className="ff-read__save">{saveState}</span></p>
        <div className="ff-read__pills">
          <span className={'ds-pill ds-pill--edge ' + (nErr ? 'ff-tone-warn' : 'ff-tone-ok')}><Icon name={nErr ? 'alert-triangle' : 'check'} size={13} />{nErr ? 'Draft \u00b7 ' + nErr + ' to fix' : 'Ready'}</span>
          <IssuesPill errors={nErr} warnings={nWarn} onClick={showIssues} pressed={open.has('issues')} />
        </div>
        {f.description ? <p className="ff-hint">{f.description}</p> : null}
        <Sect title="The flow" n={rows.length} open={open.has('tree')} onToggle={() => tg('tree')} />
        {open.has('tree') && (rows.length
          ? <Tree rows={rows} fold={fold} label="The flow" onFold={(id, v) => setFold(s => { const x = new Set(s); if (v) x.add(id); else x.delete(id); return x; })}
              onPick={(r) => r.target && r.target.nodeId && onStep(r.target.nodeId)} inFrame={(r) => kindOf.get(r.parent) === 'department'} />
          : <p className="ff-hint">No Director's node yet: Edit the flow to draw it</p>)}
        <Sect title="Team" n={f.roster.length} open={open.has('team')} onToggle={() => tg('team')} />
        {open.has('team') && (
          <div className="ff-lrows">
            {groups.flatMap(g => g.people.map(p => {
              const r = f.roster.find(x => x.id === p.id);
              return (
                <LRow key={p.id} lead={<Icon name={p.role === 'employee' ? 'user' : 'crown'} size={14} className={p.role === 'director' ? 'ff-tone-warn' : p.role === 'manager' ? 'ff-tone-accent' : ''} />}
                  name={shownName(r) || 'Unnamed'} sub={[p.id === MANAGER_ID ? 'Director' : p.role === 'manager' ? 'Manager of ' + (r.department || shownName(r)) : g.name, modelLabel(r.model, r.effort)].join(', ')}
                  right={<Icon name="chevron-right" size={13} />} onClick={() => onPerson(p.id)} />
              );
            }))}
          </div>
        )}
        <Sect title="Issues" n={all.length} open={open.has('issues')} onToggle={() => tg('issues')} />
        {open.has('issues') && (
          <div className="ff-lrows">
            {!all.length && <p className="ff-hint">Ready to run: every path can finish, every loop has a limit, every answer is wired</p>}
            {all.map((it, i) => (
              <LRow key={i} lead={<Icon name={it.level === 'warning' ? 'alert-triangle' : 'alert-circle'} size={14} className={it.level === 'warning' ? 'ff-tone-warn' : 'ff-tone-bad'} />}
                name={it.message} sub={it.fix || ''} onClick={() => onPick(it)} />
            ))}
            {all.length > 0 && <p className="ff-hint ff-closing">Checked by the server each time the factory saves</p>}
          </div>
        )}
      </div>
      <div className="ff-read__foot">
        <Btn icon="pencil" className="ff-read__edit" onClick={onEdit}>Edit the flow</Btn>
      </div>
    </div>
  );
}
