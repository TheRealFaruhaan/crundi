// The canvas's drawing (docs/build/redesign-7a.md 3.3.3 and 3.4.2): the
// nodes, the department frames (open, closed, the Director's), and the edges
// with their words on the line. The editor and the live run draw the same;
// the live run adds its state to each node's and edge's data (Viewer.jsx).
// Nothing here animates or ticks by itself: a live timer is a <Timer> on the
// one shared tick, on only while it is shown and live.
import { memo } from 'react';
import { Handle, Position, BaseEdge, EdgeLabelRenderer, getSmoothStepPath } from '@xyflow/react';
import { Icon } from './icons.jsx';
import { Timer } from './tick.jsx';
import { branchesOf, shownName, shownLabel } from '../../../src/factory-model.js';
import { handleLabel, AGENTS, isManagerNode, modelOptions, holdLive } from './convert.js';
import { snapRoute, routeD, middleOf } from './route.js';

const META = {
  start: { icon: 'play', kind: 'Start' },
  manager: { icon: 'crown', kind: 'Director' },
  employee: { icon: 'user', kind: 'Employee' },
  decision: { icon: 'decide', kind: 'Decision' },
  join: { icon: 'join', kind: 'Join' },
  ask: { icon: 'ask', kind: 'Ask me' },
  wait: { icon: 'wait', kind: 'Wait' },
  end: { icon: 'flag', kind: 'Result' },
};

/** "Opus, high" / "Sonnet": the person's model as the sub line says it. */
export function modelWords(p) {
  if (!p) return '';
  const m = p.model ? (modelOptions(p.model).find(o => o.value === p.model)?.label || p.model) : 'Default model';
  return m + (p.effort ? ', ' + p.effort : '');
}

/** The node's own sub line in the editor (the live run says what is happening instead). */
function body(n, d) {
  switch (n.type) {
    case 'start': return 'The task comes in';
    case 'manager': {
      if (!d.employee && isManagerNode(n)) return 'Nobody assigned';
      return [modelWords(d.employee), d.employee && d.employee.memory !== 'fresh' ? 'keeps memory' : ''].filter(Boolean).join(', ');
    }
    case 'employee': return d.employee ? modelWords(d.employee) + (d.employee.memory === 'keep' ? ', keeps memory' : '') : 'Nobody assigned';
    case 'join': return d.join ? 'Waits for ' + (d.join.label || 'its decision') : 'Choose which decision it joins';
    case 'ask': return n.ask.prompt || 'No question yet';
    case 'wait': return waitText(n.wait);
    case 'end': return 'Presented by the Director';
    default: return '';
  }
}

/** A wait in a few words: "10 min", "until 07:30", "until `npm test` passes (60 min max)". */
export function waitText(w) {
  if (!w) return '';
  const lim = (m) => (m >= 120 && m % 60 === 0 ? m / 60 + ' h' : m + ' min');
  if (w.kind === 'time') return 'For ' + lim(w.minutes);
  if (w.kind === 'until') return 'Until ' + w.at;
  if (w.kind === 'command') return (w.command ? 'Until `' + w.command + '` succeeds' : 'No command yet') + ' · ' + lim(w.timeout) + ' max';
  return 'For a signal' + (w.what ? ': ' + w.what : '') + ' · ' + lim(w.timeout) + ' max';
}

export function nodeTitle(n, d) {
  if (n.label) return shownLabel(n);
  if (n.type === 'employee') return d.employee?.name || 'Employee';
  if (n.type === 'manager') return shownName(d.employee) || (isManagerNode(n) ? 'Manager' : 'Director');
  return META[n.type]?.kind || n.type;
}

/** The live state at the top right: a dot (live, waiting on you, done, not started) and a mono timer while live. */
function StateMark({ live }) {
  if (!live || !live.dot) return null;
  return (
    <span className="ff-state">
      <span className={'ff-dot ' + live.dot} aria-hidden="true" />
      {live.since ? <Timer since={live.since} live /> : null}
    </span>
  );
}

/** Issues of a node: an error marks its edge and shows its first message beside it (editor); a warning a small mark. */
function IssueMark({ issues, inline }) {
  if (!issues.length) return null;
  const errors = issues.filter(i => i.level === 'error');
  const title = (errors.length ? errors : issues).map(i => i.message + (i.fix ? '\n  ' + i.fix : '')).join('\n');
  if (!errors.length) return <span className="ff-warnmark" title={title}><Icon name="alert-triangle" size={12} /></span>;
  return inline ? <div className="ff-icard" title={title}><Icon name="alert-circle" size={13} /><span>{errors[0].message}</span></div> : null;
}

/** The output ports along the bottom; an unwired one says its name under it (a wired one has it on its line). */
function Outputs({ n, outs, wired }) {
  const bottom = outs.filter(h => h !== 'finish');
  return (
    <>
      {bottom.map((h, i) => {
        const left = ((i + 1) / (bottom.length + 1)) * 100 + '%';
        const label = bottom.length > 1 || (n.type === 'manager' && branchesOf(n).length) ? handleLabel(n, h) : '';
        return (
          <Handle key={h} type="source" position={Position.Bottom} id={h} style={{ left }} className={'ff-h-out' + (n.type === 'manager' && h !== 'out' ? ' branch' : '')}>
            {label && !wired.has(h) && <span className="ff-portlabel">{label}</span>}
          </Handle>
        );
      })}
      {outs.includes('finish') && (
        <Handle type="source" position={Position.Right} id="finish" className="ff-h-out finish" title="Finish">
          {!wired.has('finish') && <span className="ff-portlabel finish">Finish</span>}
        </Handle>
      )}
    </>
  );
}

function FactoryNodeView({ data, selected }) {
  const n = data.node;
  const mgr = isManagerNode(n);
  const dir = n.type === 'manager' && !n.employeeId;
  const m = mgr ? { icon: 'crown', kind: 'Manager' } : META[n.type] || META.employee;
  const errs = data.issues.some(i => i.level === 'error');
  // A live run's state (liveDecor), else who holds it in a Dry run (F247): its dot, and the word in its sub line.
  const live = data.live || holdLive(data.tokens);
  const small = n.type === 'decision' || n.type === 'join' || n.type === 'start';
  const sub = live && live.sub != null ? live.sub : body(n, data);
  const cls = ['ff-node', 'ff-' + n.type, mgr ? 'ff-mgr' : '', dir ? 'ff-dir' : '', small ? 'ff-small' : '', selected ? 'sel' : '', errs ? 'bad' : '',
    live && live.notStarted ? 'ff-idle' : '', live && live.dot === 'live' ? 'busy' : '', data.connect ? 'ff-c-' + data.connect : '', data.retired ? 'retired' : ''].filter(Boolean).join(' ');
  const tip = n.type === 'decision' ? [n.decision.question || 'No question yet', data.answeredBy ? data.answeredBy + ' answers' : '', { yesno: 'Yes / no', one: 'Pick one', many: 'Pick any' }[n.decision.kind]].filter(Boolean).join(' · ') : undefined;
  return (
    <div className={cls} title={tip}>
      {n.type !== 'start' && <Handle type="target" position={Position.Top} id="in" className="ff-h-in" />}
      {AGENTS.has(n.type) && <Handle type="target" position={Position.Left} id="notein" className="ff-h-note in" title="Notes arrive here" />}
      <span className="ff-node-ic"><Icon name={m.icon} size={small ? 12 : 14} /></span>
      <div className="ff-node-main">
        {(mgr || dir) && <div className="ff-node-kind">{m.kind}</div>}
        <div className="ff-node-title">
          {live && live.tick ? <Icon name="check" size={13} className="ff-tick" /> : null}
          <span>{nodeTitle(n, data)}</span>
        </div>
        {!small && sub ? <div className={'ff-node-sub' + (live && live.subTone ? ' ' + live.subTone : '')}>{sub}</div> : null}
      </div>
      {n.type === 'decision' && (live && live.tag ? <span className="ds-tag">{live.tag}</span> : data.limit > 0 ? <span className="ds-tag">max {data.limit}</span> : null)}
      <StateMark live={live} />
      <IssueMark issues={data.issues} inline={!data.live && errs} />
      <Outputs n={n} outs={data.outputs} wired={data.wired || new Set()} />
      {AGENTS.has(n.type) && <Handle type="source" position={Position.Left} id="note" className="ff-h-note out" title="Drag to leave a note for someone" />}
    </div>
  );
}
export const FactoryNode = memo(FactoryNodeView);

/** The Open/Close toggle at a frame's top right (ds-ib--row, max and min). */
function Toggle({ data, open }) {
  if (!data.onToggle) return null;
  const what = open ? 'Close ' : 'Open ';
  return (
    <button type="button" className="ff-ib nodrag nopan ff-frame-tg" title={what + data.dept} aria-label={what + data.dept} aria-expanded={open}
      onClick={(e) => { e.stopPropagation(); data.onToggle(data.managerNodeId); }}>
      <Icon name={open ? 'min' : 'max'} size={14} />
    </button>
  );
}

/** A department, open: the frame behind its manager's node and the steps of its branches. Its title picks the manager. */
function FrameNodeView({ data }) {
  return (
    <div className={'ff-frame' + (data.bad ? ' bad' : '') + (data.warn ? ' warn' : '')}>
      <div className="ff-frame-head" style={data.headW ? { maxWidth: data.headW } : undefined} title={(data.dept || '') + ' \u2014 ' + (data.liveSub || data.sub || '') + '. A department: its manager and the steps of its branches. Tap to edit its manager.'}>
        <span className="ff-frame-t"><Icon name="crown" size={13} /><span>{data.dept}</span></span>
        <span className={'ff-frame-sub' + (data.liveTone ? ' ' + data.liveTone : '')}>{data.liveSub || data.sub}</span>
      </div>
      <Toggle data={data} open />
    </div>
  );
}
export const FrameNode = memo(FrameNodeView);

/** The Director's department: the whole factory, in --warn. */
function DirFrameView({ data }) {
  return (
    <div className="ff-frame ff-dirframe">
      <div className="ff-frame-head" style={data.headW ? { maxWidth: data.headW } : undefined} title={data.liveSub || data.sub || undefined}><span className="ff-frame-t"><span>{/\(Director\)\s*$/.test(String(data.title || '')) ? data.title : (data.title || 'Factory') + ' (Director)'}</span></span><span className={'ff-frame-sub' + (data.liveTone ? ' ' + data.liveTone : '')}>{data.liveSub || data.sub}</span></div>
    </div>
  );
}
export const DirFrame = memo(DirFrameView);

/**
 * A department, closed: the frame alone. Its title line, its branches as
 * chips, "Finish" with its port at the right, and its warning line when it
 * has one. Edges into the department arrive at its left; its Finish leaves
 * from the right, to its parent or the step after it.
 */
function DeptNodeView({ data, selected }) {
  const warn = data.issues.find(i => i.level === 'warning') || data.issues.find(i => i.level === 'error');
  const live = data.live || holdLive(data.tokens);
  return (
    <div className={'ff-dept' + (selected ? ' sel' : '') + (warn ? (warn.level === 'error' ? ' bad' : ' warn') : '') + (live && live.notStarted ? ' ff-idle' : '') + (data.connect ? ' ff-c-' + data.connect : '')}>
      <Handle type="target" position={Position.Top} id="in" className="ff-h-in" />
      <Handle type="target" position={Position.Left} id="notein" className="ff-h-note in" />
      <div className="ff-dept-head">
        <span className="ff-frame-t"><Icon name="crown" size={13} /><span>{data.dept}</span></span>
        <span className="ff-frame-sub">{data.sub}</span>
        <StateMark live={live} />
        <Toggle data={data} open={false} />
      </div>
      {live && live.sub ? (
        <div className={'ff-dept-line' + (live.subTone ? ' ' + live.subTone : '')}>{live.tick ? <Icon name="check" size={13} className="ff-tick" /> : <span className={'ff-dot ' + (live.dot || 'idle')} />}<span>{live.sub}</span></div>
      ) : (
        <div className="ff-dept-chips">
          {data.branches.map(b => {
            const chip = live && live.branches ? live.branches.find(x => x.id === b.id) : null;
            return <span key={b.id} className="ds-pill ds-pill--edge ff-bpill"><Icon name="branch" size={12} />{b.name}{chip && chip.round ? <span className="ff-mono">r{chip.round}</span> : null}</span>;
          })}
        </div>
      )}
      {warn && !(live && live.sub) && <div className={'ff-dept-warn' + (warn.level === 'error' ? ' bad' : '')}><Icon name={warn.level === 'error' ? 'alert-circle' : 'alert-triangle'} size={13} /><span>{warn.message}</span></div>}
      <span className="ff-dept-fin">Finish</span>
      <Handle type="source" position={Position.Right} id="finish" className="ff-h-out finish" />
      <Handle type="source" position={Position.Left} id="note" className="ff-h-note out" />
    </div>
  );
}
export const DeptNode = memo(DeptNodeView);

export const nodeTypes = { ...Object.fromEntries(Object.keys(META).map(k => [k, FactoryNode])), frame: FrameNode, dirframe: DirFrame, dept: DeptNode };

/** The arrow heads, one per edge colour, drawn with the tokens (a marker's fill set by a CSS rule reads them). */
export function Markers() {
  return (
    <svg className="ff-markers" width="0" height="0" aria-hidden="true">
      <defs>
        {['flow', 'used', 'hot', 'return', 'finish', 'note', 'bad', 'sel'].map(k => (
          <marker key={k} id={'ff-arrow-' + k} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse" markerUnits="userSpaceOnUse">
            <path d="M0 1 L9 5 L0 9 z" className={'ff-arrow ' + k} />
          </marker>
        ))}
      </defs>
    </svg>
  );
}

function FactoryEdgeView(props) {
  const { id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data, selected } = props;
  const role = data.role || 'flow';
  const note = role === 'note';
  // A connection back up the flow (a loop, a return) goes round the side in
  // its lane, rather than through the steps in between, so it reads as a loop.
  const back = !note && data.laneX != null;
  // Every line as toFlow routed it (F220, F38), on its ends as drawn; else as React Flow draws it.
  const pts = !note ? snapRoute(data.route, sourceX, sourceY, targetX, targetY) : null;
  const [path, lx, ly] = pts
    ? [routeD(pts), back ? pts[2].x : middleOf(pts).x, middleOf(pts).y]
    : back
    ? loopPath(sourceX, sourceY, targetX, targetY, data.laneX, data.laneIdx || 0, data.laneDown, data.laneUp)
    : getSmoothStepPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, borderRadius: 6, offset: 16 });
  const errs = data.issues.some(i => i.level === 'error');
  const tone = selected ? 'sel' : errs ? 'bad' : data.hot ? 'hot' : role === 'return' || role === 'job' ? 'return' : role === 'finish' ? 'finish' : note ? 'note' : data.used ? 'used' : 'flow';
  const cls = ['ff-edge', 'r-' + role, 't-' + tone, data.dim ? 'dim' : ''].filter(Boolean).join(' ');
  const label = data.liveLabel != null ? data.liveLabel : data.label;
  // Words placed by toFlow (placeSideWords) where they cover no step and no other words; moved with the line when it is drawn elsewhere.
  const side = back ? data.laneX : null;
  const wx = data.labelX != null && side != null ? data.labelX + (lx - side) : data.wordsX != null ? data.wordsX : lx;
  const wy = data.labelX != null && side != null ? data.labelY : data.wordsY != null ? data.wordsY : ly;
  const chip = data.chip || null;
  return (
    <>
      <BaseEdge id={id} path={path} className={cls} markerEnd={'url(#ff-arrow-' + tone + ')'} />
      {(label || chip) && (
        <EdgeLabelRenderer>
          <div className={'ff-elabel nodrag nopan t-' + tone + (chip ? ' chip' : '')}
            style={{ transform: `translate(-50%, -50%) translate(${wx}px,${wy}px)` }}>
            {chip && chip.dot ? <span className={'ff-dot ' + chip.dot} /> : null}
            <span>{label}</span>
            {chip && chip.round ? <span className="ff-mono">r{chip.round}</span> : null}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
export const FactoryEdge = memo(FactoryEdgeView);

/**
 * An orthogonal loop with 6 px corners: down, across to its lane, up, and back in above its target. down and up:
 * the heights of its runs to and from the lane (toFlow's, round what lies between, F23); else 16 under and over.
 */
export function loopPath(sx, sy, tx, ty, laneX, idx = 0, downAt = null, upAt = null) {
  const side = Math.max(laneX || 0, sx + 32, tx + 32);
  const r = 6, down = downAt != null ? Math.max(downAt, sy + 16) : sy + 16, up = upAt != null ? Math.min(upAt, ty - 16) : ty - 16;
  const d = [
    `M ${sx} ${sy}`, `L ${sx} ${down - r}`, `Q ${sx} ${down} ${sx + r} ${down}`,
    `L ${side - r} ${down}`, `Q ${side} ${down} ${side} ${down - r}`,
    `L ${side} ${up + r}`, `Q ${side} ${up} ${side - r} ${up}`,
    `L ${tx + r} ${up}`, `Q ${tx} ${up} ${tx} ${up + r}`, `L ${tx} ${ty}`,
  ].join(' ');
  // Its words sit on its lane, each lane's at its own height, so the loops of one department never cover each other's.
  return [d, side, up + (down - up) * (0.25 + 0.17 * (idx % 4))];
}

export const edgeTypes = { factory: FactoryEdge };
