import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { ReactFlow, ReactFlowProvider, Background, Controls, MiniMap, MarkerType, useReactFlow } from '@xyflow/react';
import { reduce, asksOf } from '../../../src/factory-journal.js';
import { rosterOf, branchesIn } from '../../../src/factory-engine.js';
import { MANAGER_ID, shownName, shownLabel } from '../../../src/factory-model.js';
import { toFlow, branchLines, branchStateText, permLine } from './convert.js';
import { nodeTypes, edgeTypes } from './nodes.jsx';
import { Icon } from './icons.jsx';
import { Toggle } from './fields.jsx';

const NO_ISSUES = { ok: true, errors: [], warnings: [] };
const POLL_MS = 4000;
const ACTIVITY_MS = 3000;

function dur(ms) {
  const m = Math.max(0, Math.round(ms / 60000));
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
}
function time(at) {
  const d = new Date(at);
  return isNaN(d) ? '' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}
const first = (s, n = 160) => { const t = String(s || '').split('\n')[0]; return t.length > n ? t.slice(0, n - 1) + '…' : t; };

/** One journal event as a line of the timeline (null: not worth showing). */
function describe(ev, names, nodes, edgesById = new Map()) {
  const who = (id) => names.get(id) || id || '';
  switch (ev.type) {
    case 'start': return { k: 'start', main: 'Started', sub: ev.task };
    case 'setup': return { k: ev.status === 'ok' ? 'info' : 'escalate', main: `Setup command ${ev.status === 'ok' ? 'ran' : 'failed'}`, sub: ev.command };
    case 'begin': return { k: 'info', main: 'The Director got the task' };
    case 'handoff': {
      const p = ev.payload || {};
      if (p.finish) return { k: 'finish', main: `${who(ev.by)} finished`, sub: first(p.summary) };
      if (p.escalate) return { k: 'escalate', main: `${who(ev.by)} escalated`, sub: first(p.escalate) };
      return { k: 'handoff', main: `${who(ev.by)} handed off`, sub: first(p.summary) };
    }
    case 'escalate': return { k: 'escalate', main: 'Sent to the Director', sub: first(ev.reason) };
    case 'ask-reply': return { k: 'info', main: 'You replied', sub: ev.note || '' };
    case 'wait-done': return { k: ev.outcome === 'timeout' ? 'escalate' : 'info', main: `${nodes.get(ev.nodeId)?.label || 'Wait'}: ${ev.outcome === 'timeout' ? 'gave up waiting' : 'over'}`, sub: first(ev.detail) };
    case 'perm-decided': return permLine(ev, who);
    case 'secrets-unlocked': return { k: 'info', main: `Secrets unlocked for this run: ${(ev.secrets || []).map(x => x.name).join(', ')}`, sub: 'Kept in memory only, until the run ends' };
    case 'secret-used': {
      const names = { manager: 'the Director', gatekeeper: 'the Gatekeeper', person: 'you', crundi: 'Crundi' };
      const by = (ev.approvedBy || []).map(x => names[x] || x).join(', then ');
      return { k: ev.ok === false ? 'escalate' : 'info', main: `${ev.employee || who(ev.employeeId)} ${ev.ok === false ? 'was refused' : 'used'} the secret "${ev.secret}"`, sub: [ev.preauthorised ? 'Pre-authorised' : '', by ? (ev.ok === false ? 'Decided by ' : 'Approved by ') + by : ''].filter(Boolean).join(' · ') };
    }
    case 'delegate': return { k: 'handoff', main: `The Director handed ${who(ev.employeeId)} a job`, sub: first(ev.task) };
    case 'step-failed': return { k: 'escalate', main: `${who(ev.employeeId)}'s turn failed`, sub: first(ev.reason) };
    case 'manager-message': return { k: 'info', main: `${ev.by ? who(ev.by) : 'The Director'} ${ev.hold ? 'held' : ev.interrupt ? 'stopped and told' : 'told'} ${who(ev.employeeId)}`, sub: first(ev.text) };
    case 'trigger-message': return { k: 'info', main: `Mid-run: trigger "${ev.name}" fired again; passed to the Director`, sub: (ev.key ? '[' + ev.key + '] ' : '') + (ev.title || '') };
    case 'team-mode': return { k: 'info', main: ev.mode === 'bypass' ? 'The team now runs with bypass' : 'The team asks again' };
    case 'policy': return { k: 'info', main: 'The Director set its permission policy', sub: first(ev.text) };
    case 'rule': return { k: 'info', main: 'Rule granted', sub: ev.rule };
    case 'retire': return { k: 'info', main: `${who(ev.employeeId)} stopped for now`, sub: 'Not needed by the current work; resumed with their memory if needed again.' };
    case 'pause': return { k: 'escalate', main: (ev.by === 'usage' ? 'Paused: usage limit' : ev.by === 'manager' ? 'Paused by the Director' : 'Paused') + (ev.mode === 'now' ? ', turns in progress stopped' : ''), sub: [ev.reason || '', ev.resumeOnReset ? 'Carries on by itself when the usage window resets' : ''].filter(Boolean).join(' · ') };
    case 'hold': return { k: 'info', main: `${who(ev.employeeId)} woke by itself and was told to hold`, sub: ev.why === 'held' ? 'The Director had told them to wait' : 'The run is paused' };
    case 'resume': return { k: 'info', main: 'Resumed' };
    case 'cap': return { k: 'escalate', main: `Limit reached (${ev.which === 'maxMinutes' ? ev.limit + ' minutes' : ev.limit + ' handoffs'})` };
    case 'run-limits': {
      const bits = [
        ...Object.entries(ev.edges || {}).map(([id, n]) => { const e = edgesById.get(id); return `${e ? (nodes.get(e.source)?.label || e.source) + ' → ' + (nodes.get(e.target)?.label || e.target) : id}: ${n ? n + ' rounds' : 'no limit'}`; }),
        ev.maxMinutes ? ev.maxMinutes + ' minutes' : '',
        ev.maxHandoffs ? ev.maxHandoffs + ' handoffs' : '',
      ].filter(Boolean);
      return { k: 'info', main: ev.by === 'manager' ? 'The Director changed the run\'s limits' : 'Run limits changed', sub: bits.join(' · ') };
    }
    case 'crash': return { k: 'crash', main: 'Crashed', sub: ev.reason };
    case 'recover': return { k: 'info', main: 'Recovered', sub: ev.note || '' };
    case 'reopen': return { k: 'escalate', main: 'Back to work', sub: first(ev.reason) };
    case 'merged': return { k: 'merged', main: 'Merged', sub: (ev.commit || '').slice(0, 7) };
    case 'kept': return { k: 'info', main: 'Kept on its branch' };
    case 'discarded': return { k: 'info', main: 'Discarded' };
    case 'undone': return { k: 'info', main: 'Merge undone' };
    case 'stop': return { k: 'crash', main: 'Stopped' };
    case 'effect-done': {
      if (ev.result?.conflicts?.length) return { k: 'escalate', main: 'Merging the branches conflicted', sub: ev.result.conflicts.map(c => c.files.join(', ')).join('; ') };
      if (ev.result?.merged?.length) return { k: 'info', main: 'Branches merged back together' };
      return null;
    }
    default: return null;
  }
}

/** What a paused run says about itself: who paused it, and whether it carries on by itself. */
function pausedText(p) {
  if (p.by === 'usage') return 'Paused: usage reached the limit set for this run; it carries on by itself after the window resets.';
  const head = p.by === 'manager' ? 'Paused by the Director' + (p.reason ? ': ' + p.reason : '') : 'Paused';
  return p.resumeOnReset ? head + '; it carries on by itself when the usage window resets.' : p.by === 'manager' && p.reason ? head : head + '.';
}

/** A running run's usage limits, changed in place. */
function LimitsEditor({ limits, busy, onSave }) {
  const [l, setL] = useState(limits);
  const [open, setOpen] = useState(false);
  useEffect(() => { if (!open) setL(limits); }, [limits, open]);
  const num = (k, lo, hi) => <input className="ff-input" type="number" min={lo} max={hi} value={l[k]} onChange={e => setL({ ...l, [k]: Number(e.target.value) })} />;
  const sum = `Pause at ${limits.pauseAt5h}% / ${limits.pauseAtWeek}% · ${limits.maxParallel ? 'at most ' + limits.maxParallel + ' at once' : 'no limit on people'}${limits.oneAtATimeAbove ? ' · one at a time above ' + limits.oneAtATimeAbove + '%' : ''}${limits.paceOnly ? ' · only when ahead of pace, always at ' + (limits.paceCeiling ?? 100) + '%' + (limits.paceResumeBehind ? ', resumes ' + limits.paceResumeBehind + ' behind' : '') : ''}`;
  return (
    <details className="ff-more" open={open} onToggle={e => setOpen(e.currentTarget.open)}>
      <summary>Usage limits: {sum}</summary>
      <div className="ff-grid2">
        <label className="ff-field"><span className="ff-field-label">5-hour, pause at %</span>{num('pauseAt5h', 50, 100)}</label>
        <label className="ff-field"><span className="ff-field-label">Weekly, pause at %</span>{num('pauseAtWeek', 50, 100)}</label>
        <label className="ff-field"><span className="ff-field-label">People at once (0: any)</span>{num('maxParallel', 0, 20)}</label>
        <label className="ff-field"><span className="ff-field-label">One at a time above %</span>{num('oneAtATimeAbove', 0, 100)}</label>
      </div>
      <Toggle checked={l.paceOnly} label="Pause only when ahead of pace" onChange={v => setL({ ...l, paceOnly: v })} />
      {l.paceOnly ? <div className="ff-grid2"><label className="ff-field"><span className="ff-field-label">Always pause at %</span><input className="ff-input" type="number" min={50} max={100} value={l.paceCeiling ?? 100} onChange={e => setL({ ...l, paceCeiling: Number(e.target.value) })} /></label><label className="ff-field"><span className="ff-field-label">Resume when behind pace by (0: at reset)</span>{num('paceResumeBehind', 0, 50)}</label></div> : null}
      <div className="ff-btnrow"><button className="ff-btn primary" disabled={!!busy} onClick={() => { onSave(l); setOpen(false); }}>Apply to this run</button></div>
    </details>
  );
}

/**
 * This run's own loop limits and caps (the server lists 'factory-run-limits'):
 * raise a loop that ran out, or the time and handoff limits, without
 * touching the factory. Only what changed is sent.
 */
function RunLimitsEditor({ loops, caps, busy, onSave }) {
  const start = () => ({ edges: Object.fromEntries(loops.map(l => [l.edgeId, l.maxRounds])), maxMinutes: caps.maxMinutes, maxHandoffs: caps.maxHandoffs });
  const [v, setV] = useState(start);
  const [open, setOpen] = useState(false);
  const key = JSON.stringify([loops, caps.maxMinutes, caps.maxHandoffs]);
  useEffect(() => { if (!open) setV(start()); }, [key, open]);
  const full = loops.filter(l => l.maxRounds > 0 && l.used >= l.maxRounds).length;
  const sum = `${caps.usedMinutes} of ${caps.maxMinutes} min · ${caps.handoffs} of ${caps.maxHandoffs} handoffs${loops.length ? ` · ${loops.length} loop${loops.length === 1 ? '' : 's'}${full ? `, ${full} used up` : ''}` : ''}`;
  const int = (x) => { const n = Number(x); return Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0; };
  const save = () => {
    const body = { edges: {} };
    for (const l of loops) if (v.edges[l.edgeId] !== l.maxRounds) body.edges[l.edgeId] = int(v.edges[l.edgeId]);
    if (v.maxMinutes !== caps.maxMinutes) body.maxMinutes = int(v.maxMinutes);
    if (v.maxHandoffs !== caps.maxHandoffs) body.maxHandoffs = int(v.maxHandoffs);
    onSave(body);
    setOpen(false);
  };
  return (
    <details className="ff-more" open={open} onToggle={e => setOpen(e.currentTarget.open)}>
      <summary>Run limits: {sum}</summary>
      {loops.map(l => (
        <label key={l.edgeId} className="ff-field">
          <span className="ff-field-label"><Icon name="loop" size={12} /> {l.from} → {l.to}: {l.used} used{l.maxRounds > 0 && l.used >= l.maxRounds ? ' (used up)' : ''} · rounds, 0: no limit</span>
          <input className="ff-input" type="number" min={l.maxRounds > 0 || l.used ? Math.max(0, l.used) : 0} max={1000} value={v.edges[l.edgeId]} onChange={e => setV({ ...v, edges: { ...v.edges, [l.edgeId]: Number(e.target.value) } })} />
        </label>
      ))}
      <div className="ff-grid2">
        <label className="ff-field"><span className="ff-field-label">Time limit, minutes ({caps.usedMinutes} used)</span><input className="ff-input" type="number" min={caps.usedMinutes + 1} max={10080} value={v.maxMinutes} onChange={e => setV({ ...v, maxMinutes: Number(e.target.value) })} /></label>
        <label className="ff-field"><span className="ff-field-label">Handoff limit ({caps.handoffs} made)</span><input className="ff-input" type="number" min={caps.handoffs + 1} max={10000} value={v.maxHandoffs} onChange={e => setV({ ...v, maxHandoffs: Number(e.target.value) })} /></label>
      </div>
      <p className="ff-hint">For this run only; the factory keeps its own. The Director is told, and a run stopped at a limit carries on once the new one leaves room.</p>
      <div className="ff-btnrow"><button className="ff-btn primary" disabled={!!busy} onClick={save}>Apply to this run</button></div>
    </details>
  );
}

/** A Wait in progress: what it waits for, how long is left, end it early. */
function WaitCard({ t, busy, act }) {
  const [, tick] = useState(0);
  useEffect(() => { const i = setInterval(() => tick(x => x + 1), 1000); return () => clearInterval(i); }, []);
  const w = t.wait;
  const left = (iso) => { const ms = Date.parse(iso) - Date.now(); if (!(ms > 0)) return 'any moment'; const m = Math.floor(ms / 60000); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : m >= 1 ? `${m} min` : `${Math.ceil(ms / 1000)} s`; };
  const url = w.signalPath ? location.origin + w.signalPath : '';
  const two = w.kind === 'command' || w.kind === 'signal';
  return (
    <div className="ff-actor">
      <div className="ff-actor-head"><Icon name="clock" size={14} />{t.label}: {w.kind === 'time' || w.kind === 'until' ? `${left(w.deadline)} left` : w.kind === 'signal' ? (w.what || 'waiting for a signal') : `trying (${w.tries} so far)`}</div>
      {two && <p className="ff-hint">Gives up in {left(w.timeoutAt)}.</p>}
      {w.kind === 'command' && w.last && <pre className="ff-pre">{w.last}</pre>}
      {url && (
        <div className="ff-field"><span className="ff-field-label">Signal URL (POST)</span>
          <div className="ff-btnrow"><input className="ff-input mono" readOnly value={url} onFocus={e => e.target.select()} /><button className="ff-btn" onClick={() => navigator.clipboard?.writeText(`curl -X POST '${url}'`)}><Icon name="copy" size={13} />curl</button></div>
          <p className="ff-hint">Body optional: {'{"note": "…"}'}, or {'{"outcome": "failed"}'} for Timed out.</p>
        </div>
      )}
      <div className="ff-btnrow">
        <button className="ff-btn" disabled={!!busy} onClick={() => act({ action: 'endWait', tokenId: t.id, outcome: 'done' }, 'wait')}>End the wait now</button>
        {two && <button className="ff-btn ghost" disabled={!!busy} onClick={() => act({ action: 'endWait', tokenId: t.id, outcome: 'timeout' }, 'wait')}>Treat as timed out</button>}
      </div>
    </div>
  );
}

function Inner({ apiFetch, runId, subscribe, openChat, onClose, mode = 'full' }) {
  const panel = mode === 'panel';
  const [chat, setChat] = useState(null);      // panel: { chatId, name } open over the graph
  const [drawer, setDrawer] = useState(false); // panel: the run / timeline pane, on demand
  const [follow, setFollow] = useState(mode === 'panel'); // the camera follows where people are working
  const rootRef = useRef(null);
  const [compact, setCompact] = useState(false);          // a narrow panel: icon-only buttons
  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => setCompact(el.clientWidth < 560));
    ro.observe(el);
    return () => ro.disconnect();
  });
  const rf = useReactFlow();
  const [events, setEvents] = useState([]);
  const [run, setRun] = useState(null);         // the server's summary (live chat ids, status)
  const [at, setAt] = useState(null);           // null = live; else event count shown
  const [sel, setSel] = useState(null);
  const [tab, setTab] = useState('run');
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [sizes, setSizes] = useState({});   // measured node sizes (minimap, fitView)
  const evRef = useRef([]);
  const recs = useRef([]);   // recs[i] = the run after i events

  const fetchAll = useCallback(async () => {
    try {
      const from = evRef.current.length;
      const [e, s] = await Promise.all([
        apiFetch(`/api/factory-runs/events?id=${encodeURIComponent(runId)}&from=${from}`).then(r => r.json()),
        apiFetch(`/api/factory-runs/get?id=${encodeURIComponent(runId)}`).then(r => r.json()),
      ]);
      if (s.ok) setRun(s.run);
      if (e.ok && e.events.length && e.from === evRef.current.length) {
        const all = [...evRef.current, ...e.events];
        for (let i = recs.current.length; i <= all.length; i++) recs.current[i] = i === 0 ? null : reduce(recs.current[i - 1], all[i - 1]);
        evRef.current = all;
        setEvents(all);
      } else if (e.ok && e.total < evRef.current.length) {
        evRef.current = []; recs.current = []; fetchAll();
      }
    } catch { /* next update tries again */ }
  }, [apiFetch, runId]);

  useEffect(() => {
    fetchAll();
    let off = null;
    let poll = null;
    if (subscribe) off = subscribe((d) => { if (!d || d.id === runId) fetchAll(); });
    else poll = setInterval(fetchAll, POLL_MS);
    return () => { if (off) off(); clearInterval(poll); };
  }, [fetchAll, subscribe, runId]);
  // Who is doing what changes all the time without changing the run: the
  // summary is fetched every few seconds while anyone is at work.
  useEffect(() => {
    // New journal events too (only what is new): a missed push must not
    // leave the graph behind the run.
    const t = setInterval(() => { if (!document.hidden) fetchAll(); }, ACTIVITY_MS);
    return () => clearInterval(t);
  }, [fetchAll]);

  const n = at == null ? events.length : at;
  const rec = recs.current[n] || null;
  const prev = n > 0 ? recs.current[n - 1] : null;
  const f = rec?.state?.snapshot;
  const names = useMemo(() => new Map((f?.roster || []).map(r => [r.id, shownName(r)])), [f]);
  const nodesById = useMemo(() => new Map((f?.nodes || []).map(x => [x.id, x])), [f]);

  const flow = useMemo(() => {
    if (!rec) return { nodes: [], edges: [] };
    const out = toFlow(f, { validation: NO_ISSUES, selection: sel ? { kind: 'node', id: sel } : null, run: rec.state, readOnly: true, sizes });
    // Each manager's branches as they stand at this point of the run: out
    // (and on which round) or back, and returns it has not read yet.
    const seats = new Map();
    try { for (const b of branchesIn(rec.state)) seats.set(b.nodeId, b); } catch { /* a run from before branches */ }
    const visited = new Set(rec.state.history.filter(h => h.type === 'handoff').map(h => h.nodeId));
    const skillsAt = new Map();
    for (const h of rec.state.history) if (h.type === 'handoff' && h.skills) skillsAt.set(h.nodeId, [...new Set([...(skillsAt.get(h.nodeId) || []), ...h.skills])]);
    for (const node of out.nodes) {
      if (node.type === 'frame') continue;
      const raw = node.data.node;
      const seat = seats.get(node.id);
      if (seat) {
        // Where each branch that is out stands: the step(s) its work is at.
        const at = (id) => [...new Set(rec.state.tokens.filter(t => t.branch && t.branch.home === node.id && t.branch.id === id).map(t => shownLabel(nodesById.get(t.nodeId)) || names.get(rosterOf(nodesById.get(t.nodeId))) || ''))].filter(Boolean).join(', ');
        node.data.branches = seat.list.map(b => ({ id: b.id, name: b.name, out: b.out, round: b.round, stopped: !!b.stopped, escalated: !!b.escalated, at: b.out ? at(b.id) : '' }));
        node.data.unread = seat.unread;
      }
      node.data.visited = visited.has(node.id);
      node.data.skills = skillsAt.get(node.id) || [];
      const who = rosterOf(raw);
      node.data.retired = !!(who && rec.run.retired[who]);
      // Someone here is waiting for a permission answer.
      node.data.blocked = !!(who && node.data.tokens.length && (rec.run.perms?.outstanding || []).some(p => p.employeeId === who));
      const last = [...rec.state.history].reverse().find(h => h.type === 'handoff' && h.nodeId === node.id);
      if (last && last.summary) node.data.live = first(last.summary, 110);
      // Live: who is here now and what they are doing this second.
      if (at == null && run && !['crashed', 'paused', 'stopped', 'finished'].includes(run.status)) {
        const tok = (run.tokens || []).find(t => t.nodeId === node.id && (t.status === 'work' || t.status === 'answer'));
        const emp = tok && run.employees?.[tok.employeeId];
        if (tok) node.data.doing = { who: names.get(tok.employeeId) || tok.employee || '', text: emp?.activity?.text || (tok.status === 'answer' ? 'Deciding' : 'Starting'), state: emp?.activity?.state || '', chatId: emp?.chatId || '' };
        // A job the Director handed out belongs to no step: draw it on the
        // person's own step, which lights up as working.
        const who = rosterOf(raw);
        const job = !tok && who && (run.tokens || []).find(t => t.job && t.employeeId === who && t.status === 'work');
        if (job && !out.nodes.some(n2 => n2 !== node && n2.data.doing && n2.data.doing.job === job.id)) {
          const e = run.employees?.[who];
          node.data.doing = { job: job.id, who: names.get(who) || job.employee || '', text: e?.activity?.text ? 'Job: ' + e.activity.text : 'Job: ' + first(job.job, 60), state: e?.activity?.state || '', chatId: e?.chatId || '' };
          node.data.tokens = [...node.data.tokens, { id: job.id, status: 'work' }];
        }
      }
    }
    // The connection(s) just taken flow for a moment. Finishing is not a
    // traversal in the engine, so the Finish connection lights up from the outcome.
    const before = prev?.state?.edgeCounts || {};
    const finished = !!rec.state.outcome;
    for (const e of out.edges) {
      const fin = e.data.edge.sourceHandle === 'finish';
      e.data.pulse = fin ? finished && !prev?.state?.outcome : (rec.state.edgeCounts[e.id] || 0) > (before[e.id] || 0);
      if (fin && finished) e.data.used = 1;
    }
    // A job the Director handed out: a temporary line from the Director straight
    // to the person, until it comes back.
    if (at == null && run) {
      const mgrNode = out.nodes.find(n => n.type !== 'frame' && n.data.node.type === 'manager' && !n.data.node.employeeId);
      for (const t of (run.tokens || []).filter(x => x.job && x.status === 'work')) {
        const target = out.nodes.find(n => n.data.doing && n.data.doing.job === t.id) || out.nodes.find(n => n.type !== 'frame' && n.data.node.employeeId === t.employeeId);
        if (!mgrNode || !target) continue;
        out.edges.push({
          id: 'job-' + t.id, source: mgrNode.id, sourceHandle: 'out', target: target.id, targetHandle: 'in',
          type: 'smoothstep', animated: true, selectable: false, focusable: false, zIndex: 5,
          label: 'Job', labelStyle: { fill: '#c4b5fd', fontSize: 11, fontWeight: 600 }, labelBgStyle: { fill: '#1e1b2e' }, labelBgPadding: [6, 3], labelBgBorderRadius: 6,
          style: { stroke: '#a78bfa', strokeWidth: 2.5, strokeDasharray: '6 5' },
          markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14, color: '#a78bfa' },
        });
      }
    }
    for (const node of out.nodes) if (sizes[node.id] && node.type !== 'frame') node.measured = sizes[node.id];
    return out;
  }, [rec, prev, f, sel, sizes, run, at, names, nodesById]);
  const onNodesChange = useCallback((changes) => {
    const dims = changes.filter(c => c.type === 'dimensions' && c.dimensions && !String(c.id).startsWith('frame:'));
    if (dims.length) setSizes(p => { const next = { ...p }; for (const c of dims) next[c.id] = { width: c.dimensions.width, height: c.dimensions.height }; return next; });
  }, []);

  const edgesById = useMemo(() => new Map((f?.edges || []).map(x => [x.id, x])), [f]);
  // One line per event, plus what the event did to the branches (a branch
  // going out, coming back or escalating, its work merged into its manager's
  // folder), worked out from the run before and after it.
  const timeline = useMemo(() => events.flatMap((ev, i) => {
    const extra = branchLines(ev, recs.current[i] || null, recs.current[i + 1] || null, f);
    const own = describe(ev, names, nodesById, edgesById);
    const keep = own && !((ev.type === 'effect-done' && extra.mergeLine) || (ev.type === 'escalate' && extra.quietEscalate)) ? [own] : [];
    return [...keep, ...extra.lines].map((x, j) => ({ i: i + 1, key: (i + 1) + '.' + j, at: ev.at, ...x }));
  }).filter(x => x.main), [events, names, nodesById, edgesById, f, n]);

  // Pause's choices (finish or stop now, carry on after the usage reset), only
  // when the server lists them in its handshake; otherwise a plain Pause.
  const [pauseOpts, setPauseOpts] = useState(false);
  const [runLimitsOk, setRunLimitsOk] = useState(false);   // 'factory-run-limits': this run's loops and caps can be raised
  const [pauseMenu, setPauseMenu] = useState(false);
  const [pauseReset, setPauseReset] = useState(false);
  useEffect(() => {
    let gone = false;
    apiFetch('/api/handshake').then(r => r.json()).then(hs => {
      if (gone) return;
      const caps = (hs && hs.server && hs.server.capabilities) || [];
      setPauseOpts(caps.includes('factory-pause-options'));
      setRunLimitsOk(caps.includes('factory-run-limits'));
    }).catch(() => {});
    return () => { gone = true; };
  }, [apiFetch]);
  const act = async (body, label) => {
    setBusy(label); setErr(''); setPauseMenu(false);
    try {
      const j = await apiFetch('/api/factory-runs', { method: 'POST', body: JSON.stringify({ id: runId, ...body }) }).then(r => r.json());
      if (!j.ok) setErr(j.error || 'That did not work.');
      else { setNote(''); fetchAll(); }
    } catch (e) { setErr(String(e.message || e)); }
    setBusy('');
  };

  // Follow the work: zoom to the steps where someone is working, and move
  // with it. Panning or zooming by hand stops following.
  const activeKey = at == null && run ? (run.tokens || []).map(t => t.nodeId && ['work', 'answer', 'ask', 'wait', 'join'].includes(t.status) ? t.nodeId
    // a job the Director handed out: the person's own step
    : t.job && t.status === 'work' ? (rec?.state?.snapshot?.nodes || []).find(n => n.type === 'employee' && n.employeeId === t.employeeId)?.id : null).filter(Boolean).sort().join(',') : '';
  useEffect(() => {
    if (!follow || !rec) return;
    const ids = activeKey ? [...new Set(activeKey.split(','))] : [];
    const t = setTimeout(() => {
      try { rf.fitView(ids.length ? { nodes: ids.map(id => ({ id })), padding: 0.45, maxZoom: 0.95, duration: 450 } : { padding: 0.15, maxZoom: 1, duration: 450 }); } catch { /* not measured yet */ }
    }, 120);
    return () => clearTimeout(t);
  }, [follow, activeKey, rf, !!rec, Object.keys(sizes).length]);
  // The embedded chat page's back arrow asks to be closed.
  useEffect(() => {
    if (!panel) return undefined;
    const onMsg = (e) => { if (e.origin === location.origin && e.data && e.data.type === 'crundi-chat-close') setChat(null); };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [panel]);
  if (!rec) return <div className="ff-loading">Loading the run…</div>;
  const live = at == null;
  const st = run && live ? run.status : rec.state.status;
  const stateLabel = { running: 'Running', waiting: 'Waiting on you', paused: 'Paused', crashed: 'Crashed', finishing: 'Done: your decision', finished: 'Finished', stopped: 'Stopped', starting: 'Starting' }[st] || st;
  const asks = live ? (run?.asks || []) : asksOf(rec);

  // A person's transcript: inside the panel, or the host's chat window.
  const openPerson = (chatId, name) => {
    if (!chatId) return;
    if (panel) { setChat({ chatId, name }); return; }
    if (openChat) openChat(chatId, name);
  };
  // Everyone at work right now, with what they are doing.
  const working = live && run && !['crashed', 'paused', 'stopped', 'finished'].includes(run.status) ? (run.tokens || []).filter(t => t.status === 'work' || t.status === 'answer').map(t => {
    const e = run.employees?.[t.employeeId] || {};
    return { id: t.id, nodeId: t.nodeId, name: names.get(t.employeeId) || t.employee || 'Someone', what: e.held ? 'Held by the Director' : t.job ? 'Job: ' + first(t.job, 50) : (e.activity?.text || (t.status === 'answer' ? 'Deciding' : 'Starting')), state: e.activity?.state || '', chatId: e.chatId || '', blocked: !!t.blocked };
  }) : [];
  const seats = live && run ? (run.waitingForSeat || []) : [];
  const strip = (working.length > 0 || seats.length > 0) && (
    <div className="ff-working">
      {working.map(w => (
        <button key={w.id} className={'ff-worker' + (w.state === 'working' ? ' busy' : '') + (w.blocked ? ' blocked' : '')} disabled={!w.chatId}
          title={w.chatId ? 'Open ' + w.name + "'s transcript" : ''} onClick={() => openPerson(w.chatId, w.name)}>
          <span className="ff-pulse" /><b>{w.name}</b><span>{w.blocked ? 'Needs permission' : w.what}</span>
        </button>
      ))}
      {seats.map(x => (
        <span key={x.tokenId} className="ff-worker queued" title="Waiting for a free seat: the run's limit on people at once"><span className="ff-pulse" /><b>{x.employee}</b><span>Waiting its turn</span></span>
      ))}
    </div>
  );
  // What needs the person, said once, at the top, with the one action that answers it.
  const needs = live && run ? (
    run.status === 'crashed' ? { k: 'bad', text: 'It stopped: ' + (run.crash?.reason || 'it was interrupted') + '. Recover picks it up where it was.', act: ['Recover', () => act({ action: 'recover', note: '' }, 'recover')] }
    : run.status === 'finishing' ? { k: 'you', text: 'Done. The result is in the Director\'s chat: merge it, ask for changes, keep the branch or discard it.', act: run.managerChatId ? ['Open the result', () => openPerson(run.managerChatId, 'Director')] : null }
    : run.capHit ? { k: 'you', text: 'It reached its limit (' + (run.capHit.which === 'maxMinutes' ? run.capHit.limit + ' minutes' : run.capHit.limit + ' handoffs') + ').', act: ['Let it carry on', () => act({ action: 'resume' }, 'resume')] }
    : (run.asks || []).length ? { k: 'you', text: 'A question for you: ' + run.asks[0].prompt, act: ['Answer', () => { setSel(null); setTab('run'); setDrawer(true); }] }
    : run.waitingOn === 'manager' ? { k: 'you', text: 'The Director is talking to you in its chat.', act: run.managerChatId ? ['Open its chat', () => openPerson(run.managerChatId, 'Director')] : null }
    : run.paused ? { k: 'info', text: pausedText(run.paused), act: ['Resume', () => act({ action: 'resume' }, 'resume')] }
    : null) : null;
  const needsBar = needs && (
    <div className={'ff-needs ' + needs.k}>
      <Icon name="alert" size={14} /><span>{needs.text}</span>
      {needs.act && <button className="ff-btn primary" disabled={!!busy} onClick={needs.act[1]}>{needs.act[0]}</button>}
    </div>
  );
  const progress = run ? [
    `${run.handoffs} handoff${run.handoffs === 1 ? '' : 's'}`,
    run.createdAt ? dur(Date.now() - Date.parse(run.createdAt)) : '',
    run.usage?.turns ? `${run.usage.turns} turns${run.usage.costUsd ? ' · $' + run.usage.costUsd.toFixed(2) : ''}` : '',
    (run.findings || []).length ? `${run.findings.filter(i => i.status === 'open' || i.status === 'claimed').length} open findings` : '',
  ].filter(Boolean).join(' · ') : '';

  // ─── Side panel ───
  // A manager's branches at the point shown, and the name of the branch a step's token is in.
  const seatOf = (nodeId) => { try { return branchesIn(rec.state).find(b => b.nodeId === nodeId) || null; } catch { return null; } };
  const branchName = (b) => ((nodesById.get(b.home)?.branches || []).find(x => x.id === b.id)?.name || b.id);
  const nodeInfo = () => {
    const node = nodesById.get(sel);
    if (!node) return null;
    const who = rosterOf(node) || (node.type === 'decision' && node.decision.answeredBy) || '';
    const person = f.roster.find(r => r.id === who);
    const chatId = live && run ? (who === MANAGER_ID ? run.managerChatId : run.employees?.[who]?.chatId) : '';
    const steps = rec.state.history.filter(h => h.type === 'handoff' && h.nodeId === node.id);
    const tokens = rec.state.tokens.filter(t => t.nodeId === node.id);
    return (
      <div className="ff-pane">
        <div className="ff-pane-title">
          <button className="ff-iconbtn" title="Back" onClick={() => setSel(null)}><Icon name="back" size={15} /></button>
          <span className="ff-kind">{shownLabel(node) || shownName(person) || node.type}</span>
        </div>
        <div className="ff-kv">
          {person && <><span>Who</span><span>{shownName(person)}{person.model ? ' · ' + person.model : ''}{person.role === 'manager' ? ' · manager of ' + (person.department || person.name) : ''}</span></>}
          <span>Now</span><span>{tokens.length ? { work: 'working on it', answer: 'deciding', ask: 'waiting for your reply', join: 'waiting for the other branches', wait: 'waiting', idle: 'waiting for its branches', delegated: 'waiting on a job', finished: 'finished' }[tokens[0].status] : steps.length ? 'done' : 'not reached yet'}{who && rec.run.retired[who] ? ' · session stopped for now' : ''}</span>
          {steps.length > 0 && <><span>Visits</span><span>{steps.length}</span></>}
          {seatOf(node.id) && <><span>Branches</span><span>{seatOf(node.id).list.map(b => `${b.name}: ${branchStateText(b)}`).join(' · ')}{seatOf(node.id).unread ? ` · ${seatOf(node.id).unread} to read` : ''}</span></>}
          {tokens[0]?.branch && <><span>Branch</span><span>{branchName(tokens[0].branch)} · round {tokens[0].branch.round}</span></>}
        </div>
        {chatId && (openChat || panel) && <button className="ff-btn primary" onClick={() => openPerson(chatId, person?.name || 'Chat')}><Icon name="ask" size={14} />Open {who === MANAGER_ID ? 'the Director\'s' : 'their'} transcript</button>}
        {!chatId && person && live && <p className="ff-hint">{who && rec.run.retired[who] ? 'Their session is stopped for now; it comes back with its memory when the work needs them.' : 'No live session right now.'}</p>}
        {steps.slice().reverse().map((h, i) => (
          <div key={i} className="ff-step">
            <div className="ff-step-head"><span>{names.get(h.by) || h.by}{h.finish ? ' · finished' : ''}</span><span>#{steps.length - i}</span></div>
            <div>{h.summary}</div>
            {h.answers && Object.keys(h.answers).length > 0 && <div className="ff-hint">Answers: {Object.entries(h.answers).map(([k, v]) => `${nodesById.get(k)?.label || k}: ${Array.isArray(v) ? (v.length ? v.join(', ') : 'none') : v}`).join(' · ')}</div>}
            {h.skills && h.skills.length > 0 && <div className="ff-node-skills">{h.skills.map(k => <span key={k} title={'/' + k}>/{String(k).split(':').pop()}</span>)}</div>}
          </div>
        ))}
      </div>
    );
  };

  const runInfo = () => (
    <div className="ff-pane">
      <div className="ff-kv">
        <span>Task</span><span>{rec.state.task}</span>
        <span>Handoffs</span><span>{rec.state.handoffs}</span>
        {run?.branch && <><span>Branch</span><span>{run.branch}</span></>}
        {run && live && run.liveSessions != null && <><span>Sessions</span><span>{run.liveSessions} live</span></>}
        {run?.usage?.turns > 0 && <><span>Spent</span><span>{run.usage.costUsd ? '$' + run.usage.costUsd.toFixed(2) + ' · ' : ''}{run.usage.turns} turns in {run.usage.chats} chats</span></>}
      </div>
      {live && run?.limits && <LimitsEditor limits={run.limits} busy={busy} onSave={(l) => act({ action: 'limits', limits: l }, 'limits')} />}
      {live && runLimitsOk && run?.caps && Array.isArray(run.loops) && ['starting', 'running', 'waiting', 'paused', 'crashed', 'finishing'].includes(run.status) && <RunLimitsEditor loops={run.loops} caps={run.caps} busy={busy} onSave={(b) => act({ action: 'runLimits', ...b }, 'runLimits')} />}
      {live && run?.waitingOn === 'manager' && <p className="ff-hint">The Director is talking to you in its chat.</p>}
      {live && run?.managerChatId && openChat && <button className="ff-btn" onClick={() => openChat(run.managerChatId, 'Director')}><Icon name="crown" size={14} />Open the Director's chat</button>}
      {asks.map(a => (
        <div key={a.tokenId} className="ff-actor">
          <div className="ff-actor-head"><Icon name="ask" size={14} />{a.prompt}</div>
          {live && <>
            <textarea className="ff-input" rows={2} placeholder="Optional note" value={note} onChange={e => setNote(e.target.value)} />
            <div className="ff-btnrow">{a.replies.map(r => <button key={r.id} className="ff-btn" disabled={!!busy} onClick={() => act({ action: 'ask', tokenId: a.tokenId, replyId: r.id, note }, 'ask')}>{r.label}</button>)}</div>
          </>}
        </div>
      ))}
      {live && (run?.tokens || []).filter(t => t.wait).map(t => <WaitCard key={t.id} t={t} busy={busy} act={act} />)}
      {(run?.findings || []).length > 0 && (
        <details className="ff-more">
          <summary>Review findings: {run.findings.filter(i => i.status === 'open' || i.status === 'claimed').length} open of {run.findings.length}</summary>
          {run.findings.map(i => (
            <div key={i.id} className="ff-hint"><b>{i.id}</b> {({ open: 'open', claimed: 'said fixed', closed: 'verified', dismissed: 'dismissed' })[i.status]}{i.blocking ? ' · blocking' : ' · nit'}{i.reopened ? ` · reopened ${i.reopened}x` : ''} · {i.by}: {i.text}{i.where ? ` (${i.where})` : ''}</div>
          ))}
        </details>
      )}
      {live && run?.status === 'crashed' && (
        <div className="ff-actor">
          <div className="ff-actor-head"><Icon name="alert" size={14} />It stopped: {run.crash?.reason}</div>
          <textarea className="ff-input" rows={2} placeholder="Anything the team should know (optional)" value={note} onChange={e => setNote(e.target.value)} />
          <div className="ff-btnrow"><button className="ff-btn primary" disabled={!!busy} onClick={() => act({ action: 'recover', note }, 'recover')}>Recover</button></div>
        </div>
      )}
      {live && run?.capHit && <div className="ff-actor"><div className="ff-actor-head"><Icon name="alert" size={14} />It reached its limit ({run.capHit.which === 'maxMinutes' ? run.capHit.limit + ' minutes' : run.capHit.limit + ' handoffs'}).</div><div className="ff-btnrow"><button className="ff-btn primary" disabled={!!busy} onClick={() => act({ action: 'resume' }, 'resume')}>Let it carry on</button></div>{runLimitsOk && run.caps && <p className="ff-hint">Or raise the limit for this run under Run limits.</p>}</div>}
      {err && <div className="ff-issue error"><Icon name="alert" size={13} /><div>{err}</div></div>}
      <p className="ff-hint">{panel ? 'Tap someone at work to read their transcript live; tap a finished step to see what happened there.' : "Tap a step to see what happened there and open that person's transcript."}</p>
    </div>
  );

  const timelinePane = () => (
    <div className="ff-pane">
      <div className="ff-timeline">
        {timeline.slice().reverse().map(t => (
          <div key={t.key || t.i} className={'ff-tl-item k-' + t.k + (t.i === n ? ' on' : '') + (t.i > n ? ' future' : '')} onClick={() => setAt(t.i === events.length ? null : t.i)}>
            <span className="ff-tl-time">{time(t.at)}</span>
            <div><div className="ff-tl-main">{t.main}</div>{t.sub && <div className="ff-tl-sub">{t.sub}</div>}</div>
          </div>
        ))}
      </div>
    </div>
  );

  const controls = live && run ? [
    ['running', 'waiting'].includes(run.status) && !run.paused && ['pause', 'Pause'],
    run.paused && ['resume', 'Resume'],
    ['running', 'waiting', 'paused', 'crashed', 'finishing'].includes(run.status) && ['stop', 'Stop'],
  ].filter(Boolean) : [];

  return (
    <div ref={rootRef} className={'ff-editor ff-viewer' + (panel ? ' ff-panelmode' : '') + (compact ? ' ff-compact' : '')}>
      <div className="ff-top">
        {onClose && <button className="ff-iconbtn" title="Back" onClick={onClose}><Icon name="back" size={16} /></button>}
        {panel && chat && <button className="ff-btn primary" title="Back to the graph" onClick={() => setChat(null)}><Icon name="back" size={14} />{!compact && 'Graph'}</button>}
        <span className="ff-name" title={f.name}>{f.name}</span>
        <span className={'ff-runstate ' + st}>{live ? stateLabel : 'Replay'}</span>
        {progress && !compact && <span className="ff-progress">{progress}</span>}
        <div className="ff-top-sp" />
        {panel && !chat && <button className={'ff-btn' + (follow ? ' primary' : '')} title="Follow: keep the view on where people are working" aria-label="Follow" onClick={() => setFollow(v => !v)}><Icon name="route" size={14} />{!compact && 'Follow'}</button>}
        {panel && <button className={'ff-btn' + (drawer ? ' primary' : '')} title="Details: the run and its timeline" aria-label="Details" onClick={() => setDrawer(v => !v)}><Icon name="sliders" size={14} />{!compact && 'Details'}</button>}
        {controls.map(([a, label]) => (
          <button key={a} className={'ff-btn' + (a === 'stop' ? ' ghost' : '')} disabled={!!busy} title={label} aria-label={label}
            onClick={() => { if (a === 'stop' && !window.confirm('Stop this factory? Its team stops; the worktree is kept.')) return; if (a === 'pause' && pauseOpts) { setPauseMenu(v => !v); return; } act({ action: a }, a); }}>
            {compact ? <Icon name={a === 'resume' ? 'play' : a} size={14} /> : label}
          </button>
        ))}
      </div>
      {pauseMenu && run && !run.paused && (
        <div className="ff-needs info ff-pause-choice">
          <span>Pause: nobody new starts a step.</span>
          <label className="ff-toggle small"><input type="checkbox" checked={pauseReset} onChange={e => setPauseReset(e.target.checked)} /><span>Carry on by itself when usage resets</span></label>
          <button className="ff-btn" disabled={!!busy} onClick={() => act({ action: 'pause', mode: 'finish', resumeOnReset: pauseReset }, 'pause')}>Let current steps finish</button>
          <button className="ff-btn ghost" disabled={!!busy} onClick={() => act({ action: 'pause', mode: 'now', resumeOnReset: pauseReset }, 'pause')}>Stop them now</button>
          <button className="ff-iconbtn" title="Cancel" aria-label="Cancel" onClick={() => setPauseMenu(false)}><Icon name="x" size={14} /></button>
        </div>
      )}
      {needsBar}
      {strip}
      <div className="ff-body">
        <div className="ff-canvas">
          <ReactFlow nodes={flow.nodes} edges={flow.edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} onNodesChange={onNodesChange}
            nodesDraggable={false} nodesConnectable={false} elementsSelectable
            onNodeClick={(_, x) => {
              // A department's name picks its manager.
              if (x.type === 'frame') { setSel(x.data.managerNodeId); setTab('run'); if (panel) setDrawer(true); return; }
              const d = x.data?.doing;
              const who = rosterOf(x.data?.node);
              const chatId = d?.chatId || (live && run && who ? (who === MANAGER_ID ? run.managerChatId : run.employees?.[who]?.chatId) : '');
              if (panel && chatId) { openPerson(chatId, d?.who || names.get(who) || 'Chat'); return; }
              setSel(x.id); setTab('run'); if (panel) setDrawer(true);
            }} onPaneClick={() => setSel(null)}
            fitView fitViewOptions={{ padding: 0.15, maxZoom: 1 }} minZoom={0.15} maxZoom={2} colorMode="dark" deleteKeyCode={null}
            onMoveStart={(e) => { if (e && follow) setFollow(false); }}
            defaultEdgeOptions={{ markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 } }}>
            <Background gap={16} size={1} />
            <Controls showInteractive={false} />
            {!panel && <MiniMap pannable zoomable nodeColor={(x) => x.type === 'frame' ? 'rgba(99,102,241,0.10)' : x.data?.tokens?.length ? '#10b981' : x.data?.visited ? '#2f6f5a' : '#4b4b70'} nodeStrokeWidth={0} maskColor="rgba(10,10,15,0.65)" />}
          </ReactFlow>
        </div>
        {panel && chat && (
          <div className="ff-chatover">
            {/* The chat page brings its own header; its back arrow comes back here. */}
            <iframe key={chat.chatId} src={'/chat/' + encodeURIComponent(chat.chatId) + '?in=graph'} title={chat.name} />
          </div>
        )}
        <div className={'ff-right' + (panel ? ' ff-drawer' + (drawer ? ' open' : '') : '')}>
          <div className="ff-tabs">
            <button className={'ff-tab' + (tab === 'run' ? ' on' : '')} onClick={() => setTab('run')}><Icon name="sliders" size={14} /><span>{sel ? 'Step' : 'Run'}</span></button>
            <button className={'ff-tab' + (tab === 'timeline' ? ' on' : '')} onClick={() => setTab('timeline')}><Icon name="route" size={14} /><span>Timeline</span></button>
          </div>
          <div className="ff-panel">{tab === 'timeline' ? timelinePane() : sel ? nodeInfo() : runInfo()}</div>
        </div>
      </div>
      {events.length > 1 && !panel && (
        <div className="ff-replay">
          <button className="ff-iconbtn" title="Step back" disabled={n <= 1} onClick={() => setAt(Math.max(1, n - 1))}><Icon name="undo" size={15} /></button>
          <input type="range" min={1} max={events.length} value={n} onChange={e => { const v = +e.target.value; setAt(v >= events.length ? null : v); }} />
          <button className="ff-iconbtn" title="Step forward" disabled={live} onClick={() => setAt(n + 1 >= events.length ? null : n + 1)}><Icon name="redo" size={15} /></button>
          <span className="ff-replay-label">{live ? 'Live' : `${time(events[n - 1]?.at)} · ${n}/${events.length}`}</span>
          {!live && <button className="ff-btn" onClick={() => setAt(null)}>Back to live</button>}
        </div>
      )}
    </div>
  );
}

export function Viewer(props) {
  return <ReactFlowProvider><Inner {...props} /></ReactFlowProvider>;
}
