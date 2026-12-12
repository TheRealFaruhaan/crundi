import { palettePeople } from './convert.js';
import { Icon } from './icons.jsx';

export const DRAG_TYPE = 'application/x-crundi-factory-node';

const ITEMS = [
  { kind: 'decision:yesno', icon: 'branch', label: 'Yes / no question' },
  { kind: 'decision:one', icon: 'branch', label: 'Pick one' },
  { kind: 'decision:many', icon: 'branch', label: 'Pick any (parallel)', hint: 'Comes with its Join' },
  { kind: 'join', icon: 'merge', label: 'Join' },
  { kind: 'ask', icon: 'ask', label: 'Ask me' },
  { kind: 'wait', icon: 'clock', label: 'Wait', hint: 'A time, a command, a signal' },
];

/** Drag onto the canvas, or tap to add in the middle of the view. */
export function Palette({ f, onAdd }) {
  const drag = (e, kind) => { e.dataTransfer.setData(DRAG_TYPE, kind); e.dataTransfer.effectAllowed = 'move'; };
  // A manager who already has its node is not offered again: a second placing would make an ordinary step of a manager.
  const people = palettePeople(f);
  const hasNode = (id) => f.nodes.some(n => n.type === 'manager' && n.employeeId === id);
  const kindFor = (r) => (r.role === 'manager' && !hasNode(r.id) ? 'manager:' : 'employee:') + r.id;
  return (
    <div className="ff-palette">
      <div className="ff-subtitle">People</div>
      {people.map(r => (
        // A manager who has no node yet is placed as its manager node; it sits on one only.
        <div key={r.id} className="ff-pal-item" draggable onDragStart={e => drag(e, kindFor(r))} onClick={() => onAdd(kindFor(r))} title={r.role === 'manager' ? 'A manager: its node has its own branches' : ''}>
          <Icon name={r.role === 'manager' ? 'crown' : 'user'} size={14} /><span>{r.name || 'Unnamed'}</span>
        </div>
      ))}
      <div className="ff-pal-item ghost" draggable onDragStart={e => drag(e, 'employee:')} onClick={() => onAdd('employee:')}>
        <Icon name="plus" size={14} /><span>Someone new</span>
      </div>
      <div className="ff-subtitle">Flow</div>
      {ITEMS.map(it => (
        <div key={it.kind} className="ff-pal-item" draggable onDragStart={e => drag(e, it.kind)} onClick={() => onAdd(it.kind)} title={it.hint || ''}>
          <Icon name={it.icon} size={14} /><span>{it.label}</span>
        </div>
      ))}
      <p className="ff-hint">Drag onto the canvas, or tap to add. Connect an output (bottom) to a step's top. Drag from the side dot of a person to leave a note. To give someone their own branches, make them a manager (Team, or their step).</p>
    </div>
  );
}
