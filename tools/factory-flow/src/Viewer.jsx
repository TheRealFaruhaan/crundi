import { useState, useEffect, useMemo, useRef, useCallback, useLayoutEffect } from 'react';
import { ReactFlow, ReactFlowProvider, Background, MiniMap, useReactFlow } from '@xyflow/react';
import { reduce, asksOf } from '../../../src/factory-journal.js';
import { rosterOf, branchesIn, personOf } from '../../../src/factory-engine.js';
import { MANAGER_ID, shownName, shownLabel } from '../../../src/factory-model.js';
import { toFlow, branchLines, branchStateText, permLine, loadClosed, saveClosed, allDepartments, departments } from './convert.js';
import { nodeTypes, edgeTypes, Markers } from './nodes.jsx';
import { Icon } from './icons.jsx';
import { Toggle } from './fields.jsx';
import { Legend, ZoomStrip, useWidth, NARROW, miniColor, PRO, fitOptions, showsMap } from './canvas.jsx';
import { liveDecor, timesOf, LIVE, hhmm, dayTime, endWordOf } from './live.js';
import { Timer, useTick, RunClock, runFigures, clock } from './tick.jsx';
import { RunDetail } from './Detail.jsx';
import { cx, Btn, IB, Seg, Crumbs, Alert, Check, PanelHead, useMenu, ask } from './ui.jsx';

const NO_ISSUES = { ok: true, errors: [], warnings: [] };
// No poll (D6): the run is fetched again on its factoryRun event. One safety
// net stays: a refetch every 60 s while the run is shown and live, which
// redraws nothing when nothing changed.
const SAFETY_MS = 60000;
// The summary's clock fields: they move on every fetch of a live run, and the
// view draws its times from the shared tick instead, so a refetch that only
// moved them redraws nothing (F120).
const CLOCK_FIELDS = new Set(['timeLeftMs', 'elapsedMs', 'usedMinutes', 'now']);
const drawnKey = (run) => JSON.stringify(run, (k, v) => (CLOCK_FIELDS.has(k) ? undefined : v));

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
      if (p.finish) return { k: 'finish', main: `${who(ev.by)} finished`, sub: first(p.summary), who: [who(ev.by)], kind: 'Finish', tone: 'ok' };
      if (p.escalate) return { k: 'escalate', main: `${who(ev.by)} escalated`, sub: first(p.escalate), who: [who(ev.by)], kind: 'escalated', tone: 'warn' };
      return { k: 'handoff', main: `${who(ev.by)} handed off`, sub: first(p.summary), who: [who(ev.by)], kind: 'handoff', tone: '' };
    }
    case 'escalate': return { k: 'escalate', main: 'Sent to the Director', sub: first(ev.reason), who: [who(ev.by || ev.employeeId) || 'Someone', 'Director'].filter(Boolean), kind: 'escalated', tone: 'warn' };
    case 'ask-reply': return { k: 'info', main: 'You replied', sub: ev.note || '', who: ['you'], kind: 'Ask me', tone: 'warn' };
    case 'wait-done': return { k: ev.outcome === 'timeout' ? 'escalate' : 'info', main: `${nodes.get(ev.nodeId)?.label || 'Wait'}: ${ev.outcome === 'timeout' ? 'gave up waiting' : 'over'}`, sub: first(ev.detail) };
    case 'perm-decided': return permLine(ev, who);
    case 'secrets-unlocked': return { k: 'info', main: `Secrets unlocked for this run: ${(ev.secrets || []).map(x => x.name).join(', ')}`, sub: 'Kept in memory only, until the run ends' };
    case 'secret-used': {
      const names = { manager: 'the Director', gatekeeper: 'the Gatekeeper', person: 'you', crundi: 'Crundi' };
      const by = (ev.approvedBy || []).map(x => names[x] || x).join(', then ');
      return { k: ev.ok === false ? 'escalate' : 'info', main: `${ev.employee || who(ev.employeeId)} ${ev.ok === false ? 'was refused' : 'used'} the secret "${ev.secret}"`, sub: [ev.preauthorised ? 'Pre-authorised' : '', by ? (ev.ok === false ? 'Decided by ' : 'Approved by ') + by : ''].filter(Boolean).join(' · ') };
    }
    case 'delegate': return { k: 'handoff', main: `The Director handed ${who(ev.employeeId)} a job`, sub: first(ev.task), who: ['Director', who(ev.employeeId)], kind: 'job', tone: '' };
    case 'step-failed': return { k: 'escalate', main: `${who(ev.employeeId)}'s turn failed`, sub: first(ev.reason) };
    case 'manager-message': return { k: 'info', main: `${ev.by ? who(ev.by) : 'The Director'} ${ev.hold ? 'held' : ev.interrupt ? 'stopped and told' : 'told'} ${who(ev.employeeId)}`, sub: first(ev.text) };
    case 'trigger-message': return { k: 'info', main: `Mid-run: trigger "${ev.name}" fired again; passed to the Director`, sub: (ev.key ? '[' + ev.key + '] ' : '') + (ev.title || '') };
    case 'team-mode': return { k: 'info', main: ev.mode === 'bypass' ? 'The team now runs with bypass' : 'The team asks again' };
    case 'policy': return { k: 'info', main: 'The Director set its permission policy', sub: first(ev.text) };
    case 'rule': return { k: 'info', main: 'Rule granted', sub: ev.rule };
    case 'retire': return { k: 'info', main: `${who(ev.employeeId)} stopped for now`, sub: 'Not needed by the current work; resumed with their memory if needed again' };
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
  if (p.by === 'usage') return 'Paused: usage reached the limit set for this run; it carries on by itself after the window resets';
  const head = p.by === 'manager' ? 'Paused by the Director' + (p.reason ? ': ' + p.reason : '') : 'Paused';
  return p.resumeOnReset ? head + '; it carries on by itself when the usage window resets' : head;
}

/** A running run's usage limits, changed in place. */
function LimitsEditor({ limits, busy, onSave, startOpen = false }) {
  const [l, setL] = useState(limits);
  const [open, setOpen] = useState(startOpen);
  useEffect(() => { if (!open) setL(limits); }, [limits, open]);
  const num = (k, lo, hi) => <input className="ff-dr-input ds-mono" type="number" min={lo} max={hi} value={l[k]} onChange={e => setL({ ...l, [k]: Number(e.target.value) })} />;
  const sum = `Pause at ${limits.pauseAt5h}% / ${limits.pauseAtWeek}% · ${limits.maxParallel ? 'at most ' + limits.maxParallel + ' at once' : 'no limit on people'}${limits.oneAtATimeAbove ? ' · one at a time above ' + limits.oneAtATimeAbove + '%' : ''}${limits.paceOnly ? ' · only when ahead of pace, always at ' + (limits.paceCeiling ?? 100) + '%' + (limits.paceResumeBehind ? ', resumes ' + limits.paceResumeBehind + ' behind' : '') : ''}`;
  return (
    <details className="ff-more ff-details" open={open} onToggle={e => setOpen(e.currentTarget.open)}>
      <summary className="ds-sect__tg"><Icon name="chevron-down" size={12} className="ds-sect__chev" /><span className="ds-sect__t">Usage limits: {sum}</span></summary>
      <div className="ff-grid2">
        <label className="ff-f"><span className="ds-label">5-hour, pause at %</span>{num('pauseAt5h', 50, 100)}</label>
        <label className="ff-f"><span className="ds-label">Weekly, pause at %</span>{num('pauseAtWeek', 50, 100)}</label>
        <label className="ff-f"><span className="ds-label">People at once (0: any)</span>{num('maxParallel', 0, 20)}</label>
        <label className="ff-f"><span className="ds-label">One at a time above %</span>{num('oneAtATimeAbove', 0, 100)}</label>
      </div>
      <Toggle checked={l.paceOnly} label="Pause only when ahead of pace" onChange={v => setL({ ...l, paceOnly: v })} />
      {l.paceOnly ? <div className="ff-grid2"><label className="ff-f"><span className="ds-label">Always pause at %</span><input className="ff-dr-input ds-mono" type="number" min={50} max={100} value={l.paceCeiling ?? 100} onChange={e => setL({ ...l, paceCeiling: Number(e.target.value) })} /></label><label className="ff-f"><span className="ds-label">Resume when behind pace by (0: at reset)</span>{num('paceResumeBehind', 0, 50)}</label></div> : null}
      <div className="ff-btnrow"><button type="button" className="ds-btn ds-btn--primary ds-btn--sm" disabled={!!busy} onClick={() => { onSave(l); setOpen(false); }}>Apply to this run</button></div>
    </details>
  );
}

/**
 * This run's own loop limits and caps (the server lists 'factory-run-limits'):
 * raise a loop that ran out, or the time and handoff limits, without
 * touching the factory. Only what changed is sent.
 */
function RunLimitsEditor({ loops, caps, busy, onSave, startOpen = false }) {
  const start = () => ({ edges: Object.fromEntries(loops.map(l => [l.edgeId, l.maxRounds])), maxMinutes: caps.maxMinutes, maxHandoffs: caps.maxHandoffs });
  const [v, setV] = useState(start);
  const [open, setOpen] = useState(startOpen);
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
    <details className="ff-more ff-details" open={open} onToggle={e => setOpen(e.currentTarget.open)}>
      <summary className="ds-sect__tg"><Icon name="chevron-down" size={12} className="ds-sect__chev" /><span className="ds-sect__t">Run limits: {sum}</span></summary>
      {loops.map(l => (
        <label key={l.edgeId} className="ff-f">
          <span className="ds-label"><Icon name="loop" size={12} /> {l.from} → {l.to}: {l.used} used{l.maxRounds > 0 && l.used >= l.maxRounds ? ' (used up)' : ''} · rounds, 0: no limit</span>
          <input className="ff-dr-input ds-mono" type="number" min={l.maxRounds > 0 || l.used ? Math.max(0, l.used) : 0} max={1000} value={v.edges[l.edgeId]} onChange={e => setV({ ...v, edges: { ...v.edges, [l.edgeId]: Number(e.target.value) } })} />
        </label>
      ))}
      <div className="ff-grid2">
        <label className="ff-f"><span className="ds-label">Time limit, minutes ({caps.usedMinutes} used)</span><input className="ff-dr-input ds-mono" type="number" min={caps.usedMinutes + 1} max={10080} value={v.maxMinutes} onChange={e => setV({ ...v, maxMinutes: Number(e.target.value) })} /></label>
        <label className="ff-f"><span className="ds-label">Handoff limit ({caps.handoffs} made)</span><input className="ff-dr-input ds-mono" type="number" min={caps.handoffs + 1} max={10000} value={v.maxHandoffs} onChange={e => setV({ ...v, maxHandoffs: Number(e.target.value) })} /></label>
      </div>
      <p className="ff-hint">For this run only; the factory keeps its own. The Director is told, and a run stopped at a limit carries on once the new one leaves room.</p>
      <div className="ff-btnrow"><button type="button" className="ds-btn ds-btn--primary ds-btn--sm" disabled={!!busy} onClick={save}>Apply to this run</button></div>
    </details>
  );
}

/** A Wait in progress: what it waits for, how long is left, end it early. */
function WaitCard({ t, busy, act, live = true }) {
  // Its countdown runs on the shared tick, only while it is shown and the wait is live (D10).
  useTick(live);
  const w = t.wait;
  const left = (iso) => { const ms = Date.parse(iso) - Date.now(); if (!(ms > 0)) return 'any moment'; const m = Math.floor(ms / 60000); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : m >= 1 ? `${m} min` : `${Math.ceil(ms / 1000)} s`; };
  const url = w.signalPath ? location.origin + w.signalPath : '';
  const two = w.kind === 'command' || w.kind === 'signal';
  return (
    <div className="ff-actor">
      <div className="ff-actor-head"><Icon name="clock" size={14} />{t.label}: {w.kind === 'time' || w.kind === 'until' ? `${left(w.deadline)} left` : w.kind === 'signal' ? (w.what || 'waiting for a signal') : `trying (${w.tries} so far)`}</div>
      {two && <p className="ff-hint">Gives up in {left(w.timeoutAt)}</p>}
      {w.kind === 'command' && w.last && <pre className="ff-pre">{w.last}</pre>}
      {url && (
        <div className="ff-f"><span className="ds-label">Signal URL (POST)</span>
          <div className="ff-btnrow"><input className="ff-dr-input ds-mono" readOnly value={url} onFocus={e => e.target.select()} /><button type="button" className="ds-btn ds-btn--sm" onClick={() => navigator.clipboard?.writeText(`curl -X POST '${url}'`)}><Icon name="copy" size={13} />curl</button></div>
          <p className="ff-hint">Body optional: {'{"note": "…"}'}, or {'{"outcome": "failed"}'} for Timed out</p>
        </div>
      )}
      <div className="ff-btnrow">
        <button type="button" className="ds-btn ds-btn--sm" disabled={!!busy} onClick={() => act({ action: 'endWait', tokenId: t.id, outcome: 'done' }, 'wait')}>End the wait now</button>
        {two && <button className="ds-btn ds-btn--ghost ds-btn--sm" disabled={!!busy} onClick={() => act({ action: 'endWait', tokenId: t.id, outcome: 'timeout' }, 'wait')}>Treat as timed out</button>}
      </div>
    </div>
  );
}

/**
 * Out now and Returns to read (3.4.2): one card at the canvas's bottom right,
 * above the zoom. Rows come from the run's view (or are worked out the same
 * way without one); a tap selects that branch's node. It folds to its head
 * under 900 canvas width.
 */
function OutCard({ out, returns, narrow, onPick, moving = true }) {
  const [open, setOpen] = useState(!narrow);
  useEffect(() => { setOpen(!narrow); }, [narrow]);
  if (!out.length && !returns.length) return null;
  return (
    <div className={'ff-outcard' + (open ? '' : ' folded')}>
      <button type="button" className="ff-outcard-head" aria-expanded={open} onClick={() => setOpen(v => !v)}>
        <span>Out now</span><span className="ff-mono ff-n">{out.length}</span>
        {!open && returns.length > 0 && <><span className="ff-sep" /><span>Returns to read</span><span className="ff-mono ff-n">{returns.length}</span></>}
        <Icon name={open ? 'chevron-down' : 'chevron-up'} size={12} />
      </button>
      {open && out.map(o => (
        <button type="button" key={o.key} className="ff-outrow" onClick={() => onPick(o.nodeId)}>
          <span className={'ff-dot ' + (o.tone === 'warn' ? 'warn' : moving ? 'live' : 'parked')} />
          <span className="ff-outrow-t"><b>{o.name}</b>{o.dept ? ', ' + o.dept : ''}{o.round ? <>, round <span className="ff-mono">{o.round}</span>{o.of ? <> of <span className="ff-mono">{o.of}</span></> : null}</> : null}{o.words ? <>: <span className={o.tone === 'warn' ? 'warn' : ''}>{o.words}</span></> : null}</span>
          {o.since ? <Timer since={o.since} live className="ff-mono ff-rt" /> : <span />}
        </button>
      ))}
      {open && returns.length > 0 && (
        <>
          <div className="ff-outcard-sect"><span>Returns to read</span><span className="ff-mono ff-n">{returns.length}</span></div>
          {returns.map(r => (
            <button type="button" key={r.key} className="ff-outrow" onClick={() => onPick(r.nodeId)}>
              <span className="ff-dot unread" />
              <span className="ff-outrow-t"><b>{r.name}</b> {r.what}{r.words ? ', ' + r.words : ''}</span>
              <span className="ff-mono ff-rt">{r.at ? hhmm(r.at) : ''}</span>
            </button>
          ))}
        </>
      )}
    </div>
  );
}

function Inner({ apiFetch, runId, subscribe, openChat, onClose, mode = 'full', onCommit = null, chrome = true, slot = null, only = '' }) {
  const panel = mode === 'panel';
  // Live | Detail (3.4.1, 3.5); only 'detail': the Detail alone (mountDetail).
  const [view, setView] = useState(only === 'detail' ? 'detail' : 'live');
  const [moreMenu, openMore] = useMenu();
  // The host's chat column (chatSlot), placed at the right under the bar; hidden in Detail and when the host hides it.
  const [slotEl, setSlotEl] = useState(() => (slot && slot.el) || null);
  const [noChat, setNoChat] = useState(false);
  const slotHost = useRef(null);
  const [loaded, setLoaded] = useState(false);   // the run has drawn: the slot's place exists
  const reopenRef = useRef(null);
  const originRef = useRef(null);
  useEffect(() => {
    if (!slot) return undefined;
    const on = () => setSlotEl(slot.el);
    slot.subs.add(on); on();
    return () => { slot.subs.delete(on); };
  }, [slot]);
  useLayoutEffect(() => {
    if (!slotEl || !slotHost.current) return undefined;
    // Where the host had it (its run screen's work area): watched for the host hiding its chat.
    if (!originRef.current || originRef.current.el !== slotEl) originRef.current = { el: slotEl, parent: slotEl.parentElement && !slotEl.parentElement.classList.contains('ff-chatcol') ? slotEl.parentElement : null };
    const origin = originRef.current.parent;
    // The host's own way back to its chat sits over our bar: ours is in the bar's "…".
    const canvas = slotHost.current.closest('.fac-run__canvas');
    const reopen = canvas && canvas.querySelector('.fac-run__reopen');
    if (reopen) { reopenRef.current = reopen; reopen.style.display = 'none'; }
    if (slotEl.parentElement !== slotHost.current) slotHost.current.appendChild(slotEl);
    if (!origin || origin === slotHost.current) return undefined;
    // One chat column (F80): the host's grid gives up the column it kept for the chat while the view holds it.
    origin.classList.add('ff-chat-taken');
    const read = () => setNoChat(origin.classList.contains('fac-run__work--nochat'));
    read();
    // Only when the host changes its class (Close, Reopen): no timer.
    const mo = new MutationObserver(read);
    mo.observe(origin, { attributes: true, attributeFilter: ['class'] });
    return () => mo.disconnect();
  }, [slotEl, view, loaded]);
  // Gone (the run screen closed, or the view drawn afresh): the chat goes back where the host had it.
  useEffect(() => () => {
    const o = originRef.current;
    if (!o || !o.parent) return;
    o.parent.classList.remove('ff-chat-taken');
    if (o.el && o.el.parentElement && o.el.parentElement.classList.contains('ff-chatcol')) o.parent.appendChild(o.el);
  }, []);
  const [chat, setChat] = useState(null);      // panel: { chatId, name } open over the graph
  const [drawer, setDrawer] = useState(false); // panel: the run / timeline pane, on demand
  const [follow, setFollow] = useState(mode === 'panel'); // the camera follows where people are working
  // Its width, observed once (a narrow panel: icon-only buttons); the canvas's for the legend and the card.
  const [rootRef, rootW] = useWidth();
  const compact = rootW > 0 && rootW < 560;
  const [canvasRef, canvasW, canvasH] = useWidth();
  // Each commit of the view, counted for the idle check (scripts/test-factory-flow-idle.mjs): a still run makes none.
  useLayoutEffect(() => { if (onCommit) onCommit(); });
  const rf = useReactFlow();
  const [events, setEvents] = useState([]);
  const [run, setRun] = useState(null);         // the server's summary (live chat ids, status)
  const [loadErr, setLoadErr] = useState('');  // why the run could not be read, before any of it was (with Retry)
  const [at, setAt] = useState(null);           // null = live; else event count shown
  const [sel, setSel] = useState(null);
  const [tab, setTab] = useState('run');
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [sizes, setSizes] = useState({});   // measured node sizes (minimap, fitView)
  const evRef = useRef([]);
  const runKey = useRef('');
  const recs = useRef([]);   // recs[i] = the run after i events

  const fetchAll = useCallback(async () => {
    try {
      const from = evRef.current.length;
      const [e, s] = await Promise.all([
        apiFetch(`/api/factory-runs/events?id=${encodeURIComponent(runId)}&from=${from}`).then(r => r.json()),
        apiFetch(`/api/factory-runs/get?id=${encodeURIComponent(runId)}`).then(r => r.json()),
      ]);
      // Nothing read yet and the server says why: that, with Retry, never "Loading" for ever.
      if (!evRef.current.length) setLoadErr(!e.ok ? (e.error || 'The run\'s events could not be read') : !s.ok ? (s.error || 'The run could not be read') : '');
      // The same summary again draws nothing.
      if (s.ok) { const key = drawnKey(s.run); if (key !== runKey.current) { runKey.current = key; setRun(s.run); } }
      if (e.ok && e.events.length && e.from === evRef.current.length) {
        const all = [...evRef.current, ...e.events];
        for (let i = recs.current.length; i <= all.length; i++) recs.current[i] = i === 0 ? null : reduce(recs.current[i - 1], all[i - 1]);
        evRef.current = all;
        setEvents(all);
      } else if (e.ok && e.total < evRef.current.length) {
        evRef.current = []; recs.current = []; fetchAll();
      }
    } catch (err) { if (!evRef.current.length) setLoadErr(String((err && err.message) || err || 'The server could not be reached')); /* else the next update tries again */ }
  }, [apiFetch, runId]);

  useEffect(() => {
    fetchAll();
    const off = subscribe ? subscribe((d) => { if (!d || d.id === runId) fetchAll(); }) : null;
    return () => { if (off) off(); };
  }, [fetchAll, subscribe, runId]);
  // The safety net: a missed event must not leave the view behind a live run.
  // Only while the view is shown (F121): mounted but hidden (another tab of
  // the host, display none: width 0) it stops, and catches up once when shown.
  const isLive = !!run && LIVE.has(run.status);
  const shown = rootW > 0;
  const wasShown = useRef(true);
  useEffect(() => {
    if (!isLive || !shown) { wasShown.current = shown; return undefined; }
    if (!wasShown.current) fetchAll();
    wasShown.current = true;
    const every = (typeof window !== 'undefined' && window.__FF_SAFETY_MS) || SAFETY_MS;
    const t = setInterval(() => { if (!document.hidden) fetchAll(); }, every);
    return () => clearInterval(t);
  }, [fetchAll, isLive, shown]);

  const n = at == null ? events.length : at;
  const rec = recs.current[n] || null;
  useEffect(() => { if (rec && !loaded) setLoaded(true); }, [!!rec]);
  const prev = n > 0 ? recs.current[n - 1] : null;
  const f = rec?.state?.snapshot;
  const names = useMemo(() => new Map((f?.roster || []).map(r => [r.id, shownName(r)])), [f]);
  const nodesById = useMemo(() => new Map((f?.nodes || []).map(x => [x.id, x])), [f]);

  // Departments drawn closed, kept per factory on this device (as in the editor); Open all / Close all.
  const factoryKey = run?.factoryId || (f && f.id) || '';
  const [closed, setClosed] = useState(() => new Set());
  useEffect(() => { if (factoryKey) setClosed(loadClosed(factoryKey)); }, [factoryKey]);
  const closedRef = useRef(closed); closedRef.current = closed;
  const keepClosed = useCallback((next) => { setClosed(next); if (factoryKey) saveClosed(factoryKey, next); }, [factoryKey]);
  const toggleDept = useCallback((id) => { const next = new Set(closedRef.current); if (next.has(id)) next.delete(id); else next.add(id); keepClosed(next); }, [keepClosed]);
  const hasDepts = useMemo(() => !!f && departments(f).size > 0, [f]);

  // When each node was handed off from and each token arrived, and the hot path, up to the point shown.
  const times = useMemo(() => timesOf(events, recs.current, n), [events, n]);
  const going = at == null && !!run && LIVE.has(run.status);
  const decor = useMemo(() => {
    if (!rec) return null;
    return liveDecor({ f, state: rec.state, run: at == null ? run : null, live: at == null, times, view: at == null && run ? run.view || null : null });
  }, [rec, f, run, at, times]);

  const flow = useMemo(() => {
    if (!rec || !decor) return { nodes: [], edges: [] };
    const out = toFlow(f, { validation: NO_ISSUES, selection: sel ? { kind: 'node', id: sel } : null, run: rec.state, readOnly: true, sizes, closed, onToggle: toggleDept });
    for (const node of out.nodes) {
      if (node.type === 'dirframe') { const fr = decor.frames.get('director'); node.data = { ...node.data, liveSub: (fr && fr.sub) || '', liveTone: (fr && fr.tone) || '' }; continue; }
      if (node.type === 'frame') { const fr = decor.frames.get(node.data.managerNodeId); if (fr && fr.sub) node.data = { ...node.data, liveSub: fr.sub, liveTone: fr.tone }; continue; }
      const raw = node.data.node;
      const x = decor.nodes.get(node.id);
      if (node.type === 'dept') {
        const fr = decor.frames.get(node.id);
        node.data.live = { ...(x || {}), dot: (x && x.dot) || 'idle', sub: (fr && fr.sub) || '', subTone: (fr && fr.tone === 'idle') ? '' : (fr && fr.tone) || (x && x.subTone) || '', notStarted: !!(fr && fr.tone === 'idle'), tick: !!(x && x.tick) };
        continue;
      }
      if (x) node.data.live = { ...x, since: going ? x.since : 0 };
      const who = rosterOf(raw);
      node.data.retired = !!(who && rec.run.retired[who]);
      // A job the Director handed out belongs to no step: drawn on the person's own step, at work.
      if (going) {
        const job = who && !(x && x.dot === 'live') && (run.tokens || []).find(t => t.job && t.employeeId === who && t.status === 'work');
        if (job && !out.nodes.some(n2 => n2 !== node && n2.data && n2.data.jobId === job.id)) {
          const e = run.employees?.[who];
          node.data.jobId = job.id;
          node.data.live = { ...(node.data.live || {}), dot: 'live', notStarted: false, tick: false, sub: e?.activity?.text ? 'Job: ' + e.activity.text : 'Job: ' + first(job.job, 60) };
        }
      }
    }
    for (const e of out.edges) {
      const x = decor.edges.get(e.id);
      if (!x) continue;
      e.data.used = x.used;
      e.data.hot = x.hot;
      if (x.chip) e.data.chip = x.chip;
      if (x.liveLabel) e.data.liveLabel = x.liveLabel;
      else if (x.roundsUsed != null && e.data.label) e.data.liveLabel = e.data.label.replace(/max (\d+)/, (_, m) => `${x.roundsUsed} of ${m}`);
    }
    // A job the Director handed out: a still dashed line from the Director straight to the person, until it comes back.
    if (going) {
      const mgrNode = out.nodes.find(x => x.data && x.data.node && x.data.node.type === 'manager' && !x.data.node.employeeId);
      for (const t of (run.tokens || []).filter(x => x.job && x.status === 'work')) {
        const target = out.nodes.find(x => x.data && x.data.jobId === t.id) || out.nodes.find(x => x.data && x.data.node && x.data.node.employeeId === t.employeeId);
        if (!mgrNode || !target) continue;
        out.edges.push({
          id: 'job-' + t.id, source: mgrNode.id, sourceHandle: mgrNode.data.outputs.includes('out') ? 'out' : mgrNode.data.outputs[0], target: target.id, targetHandle: 'in',
          type: 'factory', selectable: false, focusable: false, zIndex: 5,
          data: { edge: { id: 'job-' + t.id, kind: 'flow' }, role: 'job', label: 'Job', issues: [], used: 0 },
        });
      }
    }
    for (const node of out.nodes) if (sizes[node.id] && node.type !== 'frame' && node.type !== 'dirframe' && node.type !== 'dept') node.measured = sizes[node.id];
    return out;
  }, [rec, decor, f, sel, sizes, run, going, closed, toggleDept]);
  const onNodesChange = useCallback((changes) => {
    const dims = changes.filter(c => c.type === 'dimensions' && c.dimensions && !String(c.id).startsWith('frame:') && !closedRef.current.has(c.id));
    if (dims.length) setSizes(p => { const next = { ...p }; for (const c of dims) next[c.id] = { width: c.dimensions.width, height: c.dimensions.height }; return next; });
  }, []);

  const edgesById = useMemo(() => new Map((f?.edges || []).map(x => [x.id, x])), [f]);
  // One line per event, plus what the event did to the branches (a branch
  // going out, coming back or escalating, its work merged into its manager's
  // folder), worked out from the run before and after it.
  // Who a handoff went to: the people at work after it who were not before (the Detail's "Web lead to Director").
  const receivers = (before, after) => {
    if (!after || !after.state) return [];
    const was = new Set(((before && before.state && before.state.tokens) || []).filter(t => t.status === 'work' || t.status === 'answer').map(t => t.id + '|' + t.nodeId));
    const out = [];
    for (const t of after.state.tokens || []) {
      if (!(t.status === 'work' || t.status === 'answer') || was.has(t.id + '|' + t.nodeId)) continue;
      let p = ''; try { p = personOf(after.state, t); } catch { p = ''; }
      const nm = names.get(p) || '';
      if (nm && !out.includes(nm)) out.push(nm);
    }
    return out;
  };
  const timeline = useMemo(() => events.flatMap((ev, i) => {
    const extra = branchLines(ev, recs.current[i] || null, recs.current[i + 1] || null, f);
    const own = describe(ev, names, nodesById, edgesById);
    if (own && ev.type === 'handoff' && own.who) {
      const to = receivers(recs.current[i] || null, recs.current[i + 1] || null).filter(x => x !== own.who[0]);
      own.who = [...own.who, ...to];
    }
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
  // The bench's question and words (crundi-factory-bench.js), in the shared dialog (F201).
  const askStop = () => ask({ title: 'Stop this factory?', body: 'Its team stops; the worktree is kept', yes: 'Stop', danger: true, icon: 'stop' });
  const act = async (body, label) => {
    setBusy(label); setErr(''); setPauseMenu(false);
    try {
      const j = await apiFetch('/api/factory-runs', { method: 'POST', body: JSON.stringify({ id: runId, ...body }) }).then(r => r.json());
      if (!j.ok) setErr(j.error || 'That did not work');
      else { setNote(''); fetchAll(); }
    } catch (e) { setErr(String(e.message || e)); }
    setBusy('');
  };

  // The Out now card stands over the canvas's bottom right while the run is live: a fit keeps that height clear.
  const outRoom = at == null && decor && decor.out && decor.out.length && showsMap(canvasW) ? 190 : 0;
  // Follow the work: zoom to the steps where someone is working, and move
  // with it. Panning or zooming by hand stops following.
  const activeKey = at == null && run ? (run.tokens || []).map(t => t.nodeId && ['work', 'answer', 'ask', 'wait', 'join'].includes(t.status) ? t.nodeId
    // a job the Director handed out: the person's own step
    : t.job && t.status === 'work' ? (rec?.state?.snapshot?.nodes || []).find(n => n.type === 'employee' && n.employeeId === t.employeeId)?.id : null).filter(Boolean).sort().join(',') : '';
  useEffect(() => {
    if (!follow || !rec) return;
    const ids = activeKey ? [...new Set(activeKey.split(','))] : [];
    const t = setTimeout(() => {
      try { rf.fitView(ids.length ? { nodes: ids.map(id => ({ id })), padding: 0.45, maxZoom: 0.95, duration: 450 } : fitOptions(canvasW, { duration: 450 }, outRoom)); } catch { /* not measured yet */ }
    }, 120);
    return () => clearTimeout(t);
  }, [follow, activeKey, rf, !!rec, Object.keys(sizes).length]);
  // The run fits the free area (F37): until the person pans or zooms by
  // hand, the whole run is fitted again when the canvas changes size (the
  // host's chat column coming in, the window resized) and once its steps are
  // measured. Nothing runs between those changes.
  const handMoved = useRef(false);
  useEffect(() => {
    if (follow || !rec || handMoved.current || !canvasW || !canvasH) return undefined;
    const t = setTimeout(() => { try { rf.fitView(fitOptions(canvasW, {}, outRoom)); } catch { /* not measured yet */ } }, 60);
    return () => clearTimeout(t);
  }, [canvasW, canvasH, follow, rf, !!rec, Object.keys(sizes).length, outRoom]);
  // The zoom strip's "go to the current step" (F32): once, without following.
  const goCurrent = () => {
    const ids = activeKey ? [...new Set(activeKey.split(','))] : [];
    if (!ids.length) return;
    try { rf.fitView({ nodes: ids.map(id => ({ id })), padding: 0.45, maxZoom: 0.95, duration: 300 }); } catch { /* not measured yet */ }
  };
  // The embedded chat page's back arrow asks to be closed.
  useEffect(() => {
    if (!panel) return undefined;
    const onMsg = (e) => { if (e.origin === location.origin && e.data && e.data.type === 'crundi-chat-close') setChat(null); };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [panel]);
  if (!rec) {
    if (!loadErr) return <div className="ff-loading">Loading the run…</div>;
    return <div className="ff-loading ff-loaderr"><Alert action={<Btn sm icon="rotate-ccw" onClick={() => { setLoadErr(''); fetchAll(); }}>Retry</Btn>}>{loadErr}</Alert></div>;
  }
  const live = at == null;
  const st = run && live ? run.status : rec.state.status;
  // A run that ended says how (F173, WS-27): the outcome's word, as the server's line has it ("Discarded", not "Finished").
  const endWord = live ? endWordOf(run) : '';
  // The bar's word and dot, in Android's order (RunWords.state): a run that waits on the person for anything (a
  // permission, a question: the server's view.waiting) says "Waiting on you" in --warn, whatever its status (F240);
  // a paused, stopped or ended run is grey, a crashed one --bad, and only a running one green (F238).
  const waitsOnYou = live && !!run && ['running', 'waiting', 'starting'].includes(run.status) && !run.paused
    && (run.status === 'waiting' || ((run.view && run.view.waiting) || []).length > 0 || (run.asks || []).length > 0);
  const [stateLabel, dot] = endWord ? [endWord, 'ds-dot--parked']
    : st === 'finishing' ? ['Finished: your decision', 'ds-dot--warn']
    : st === 'crashed' || st === 'failed' ? [st === 'crashed' ? 'Crashed' : 'Failed', 'ds-dot--bad']
    : st === 'paused' || (live && run && run.paused && !['stopped', 'finished'].includes(st)) ? ['Paused', 'ds-dot--parked']
    : waitsOnYou || st === 'waiting' ? ['Waiting on you', 'ds-dot--warn']
    : st === 'running' || st === 'starting' ? [st === 'running' ? 'Running' : 'Starting', 'ds-dot--ok']
    : [{ finished: 'Finished', stopped: 'Stopped', merged: 'Merged', kept: 'Kept on its branch', discarded: 'Discarded' }[st] || st, 'ds-dot--parked'];
  // Only a run still going can be answered (F206): a stopped run's Ask is shown in its replay, not offered.
  const answerable = !!run && ['running', 'waiting', 'paused'].includes(run.status);
  const asks = live ? (answerable ? run.asks || [] : []) : asksOf(rec);
  // Permission requests waiting on the person (F202): the Director's own (answered in its chat) and the team's that came up to it.
  const perms = live && answerable ? ((run.view && run.view.waiting) || []).filter(w => w.kind === 'permission') : [];

  // A person's transcript: inside the panel, or the host's chat window.
  const openPerson = (chatId, name) => {
    if (!chatId) return;
    if (panel) { setChat({ chatId, name }); return; }
    if (openChat) openChat(chatId, name);
  };
  // Everyone at work right now, with what they are doing.
  const working = live && run && !['crashed', 'paused', 'stopped', 'finished'].includes(run.status) ? (run.tokens || []).filter(t => t.status === 'work' || t.status === 'answer').map(t => {
    const e = run.employees?.[t.employeeId] || {};
    // What they really are (not "Starting" for everyone who has not begun): working, deciding, waiting for a PC, held, paused, queued behind their own earlier step, or not started.
    const what = e.held ? 'Held by the Director' : t.blocked ? 'Needs permission' : t.waitingForPc ? 'Waiting for ' + t.waitingForPc : run.paused ? 'Paused'
      : t.job ? 'Job: ' + first(t.job, 50) : e.activity?.text ? e.activity.text : t.status === 'answer' ? 'Deciding'
      : e.busy === t.id || e.activity?.state === 'working' ? 'Working' : e.busy ? 'Queued' : !e.chatId ? 'Not started' : 'Waiting';
    return { id: t.id, nodeId: t.nodeId, name: names.get(t.employeeId) || t.employee || 'Someone', what, state: e.activity?.state || '', chatId: e.chatId || '', blocked: !!t.blocked, quiet: what === 'Not started' || what === 'Queued' || what === 'Waiting' };
  }) : [];
  const seats = live && run ? (run.waitingForSeat || []) : [];
  const strip = (working.length > 0 || seats.length > 0) && (
    <div className="ff-working">
      {working.map(w => (
        <button key={w.id} type="button" className={cx('ds-pill', 'ds-pill--edge', 'ff-worker', w.what === 'Working' && 'busy', w.blocked && 'blocked', w.quiet && 'quiet')} disabled={!w.chatId}
          title={w.chatId ? 'Open ' + w.name + "'s transcript" : ''} onClick={() => openPerson(w.chatId, w.name)}>
          <span className={cx('ds-dot', w.blocked ? 'ds-dot--warn' : w.what === 'Working' || w.state === 'working' ? 'ds-dot--ok' : 'ds-dot--parked')} aria-hidden="true" /><b>{w.name}</b><span>{w.what}</span>
        </button>
      ))}
      {seats.map(x => (
        <span key={x.tokenId} className="ds-pill ds-pill--edge ff-worker quiet" title="Waiting for a free seat: the run's limit on people at once"><span className="ds-dot ds-dot--parked" aria-hidden="true" /><b>{x.employee}</b><span>Waiting its turn</span></span>
      ))}
    </div>
  );
  // What needs the person, said once, at the top, with the one action that answers it.
  const needs = live && run ? (
    run.status === 'crashed' ? { k: 'bad', text: 'It stopped: ' + (run.crash?.reason || 'it was interrupted') + '. Recover picks it up where it was.', act: ['Recover', () => act({ action: 'recover', note: '' }, 'recover')] }
    : run.status === 'finishing' ? { k: 'you', text: 'Done. The result is in the Director\'s chat: merge it, ask for changes, keep the branch or discard it.', act: run.managerChatId ? ['Open the result', () => openPerson(run.managerChatId, 'Director')] : null }
    : run.capHit && answerable ? { k: 'you', text: 'It reached its limit (' + (run.capHit.which === 'maxMinutes' ? run.capHit.limit + ' minutes' : run.capHit.limit + ' handoffs') + ')', act: ['Let it carry on', () => act({ action: 'resume' }, 'resume')] }
    : asks.length ? { k: 'you', text: 'A question for you: ' + asks[0].prompt, act: ['Answer', () => { setSel(null); if (slotEl || !panel) setView('detail'); else { setTab('run'); setDrawer(true); } }] }
    : perms.length ? { k: 'you', text: 'Waiting for you: ' + perms[0].title.replace(/^Allow /, 'allow ') + (perms.length > 1 ? ' and ' + (perms.length - 1) + ' more' : ''), act: run.managerChatId ? ['Open its chat', () => openPerson(run.managerChatId, 'Director')] : null }
    : run.waitingOn === 'manager' ? { k: 'you', text: 'The Director is talking to you in its chat', act: run.managerChatId ? ['Open its chat', () => openPerson(run.managerChatId, 'Director')] : null }
    : (run.pcsAway || []).some(p => p.overdue) ? { k: 'you', text: (run.pcsAway.find(p => p.overdue).worker || 'A PC') + ' has been offline ' + run.pcsAway.find(p => p.overdue).minutes + ' minutes; its steps wait for it', act: ['Move to this server', () => act({ action: 'moveToServer', worker: run.pcsAway.find(p => p.overdue).workerId || '' }, 'move')] }
    : run.paused ? { k: 'info', text: pausedText(run.paused), act: ['Resume', () => act({ action: 'resume' }, 'resume')] }
    : null) : null;
  const needsBar = needs && (
    <Alert tone={needs.k === 'bad' ? 'bad' : needs.k === 'info' ? 'info' : 'warn'} className="ff-barline ff-needs" action={needs.act ? <Btn v="primary" sm disabled={!!busy} onClick={needs.act[1]}>{needs.act[0]}</Btn> : null}>{needs.text}</Alert>
  );
  // The run's time: the server's one figure (F4), on the shared tick only while its clock runs.
  const elapsed = run ? <RunClock run={run} going={going} className="ff-timer ff-elapsed" /> : null;
  const maxMs = runFigures(run).maxMs;
  const progress = run ? [
    `${run.handoffs} handoff${run.handoffs === 1 ? '' : 's'}`,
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
    // Now: what is happening there, and only while the run takes answers (F232); a run that stopped, crashed or
    // ended says where it was.
    return (
      <div className="ff-pane">
        <PanelHead icon={node.type === 'manager' ? 'crown' : node.type === 'decision' ? 'decide' : node.type === 'ask' ? 'ask' : node.type === 'wait' ? 'wait' : 'user'} roleTone={node.type === 'manager' ? (node.employeeId ? 'accent' : 'warn') : 'muted'}
          name={shownLabel(node) || shownName(person) || node.type} role={person && person.role === 'manager' ? 'Manager of ' + (person.department || person.name) : ''} onClose={() => { setSel(null); if (panel) setDrawer(false); }} />
        <div className="ff-kv">
          {person && <><span>Who</span><span>{shownName(person)}{person.model ? ' · ' + person.model : ''}{person.role === 'manager' ? ' · manager of ' + (person.department || person.name) : ''}</span></>}
          <span>Now</span><span>{tokens.length && live && run && !answerable ? 'here when it ' + (run.status === 'crashed' ? 'crashed' : run.status === 'stopped' || run.status === 'failed' ? 'stopped' : 'ended') : tokens.length ? { work: 'working on it', answer: 'deciding', ask: 'waiting for your reply', join: 'waiting for the other branches', wait: 'waiting', idle: 'waiting for its branches', delegated: 'waiting on a job', finished: 'finished' }[tokens[0].status] : steps.length ? 'done' : 'not reached yet'}{who && rec.run.retired[who] ? ' · session stopped for now' : ''}</span>
          {steps.length > 0 && <><span>Visits</span><span>{steps.length}</span></>}
          {seatOf(node.id) && <><span>Branches</span><span>{seatOf(node.id).list.map(b => `${b.name}: ${branchStateText(b)}`).join(' · ')}{seatOf(node.id).unread ? ` · ${seatOf(node.id).unread} to read` : ''}</span></>}
          {tokens[0]?.branch && <><span>Branch</span><span>{branchName(tokens[0].branch)} · round {tokens[0].branch.round}</span></>}
        </div>
        {chatId && (openChat || panel) && <button type="button" className="ds-btn ds-btn--primary ds-btn--sm" onClick={() => openPerson(chatId, person?.name || 'Chat')}><Icon name="ask" size={14} />Open {who === MANAGER_ID ? 'the Director\'s' : 'their'} transcript</button>}
        {!chatId && person && live && <p className="ff-hint">{who && rec.run.retired[who] ? 'Their session is stopped for now; it comes back with its memory when the work needs them' : 'No live session right now'}</p>}
        {steps.slice().reverse().map((h, i) => (
          <div key={i} className="ff-step">
            <div className="ff-step-head"><span>{names.get(h.by) || h.by}{h.finish ? ' · finished' : ''}</span><span>#{steps.length - i}</span></div>
            <div>{h.summary}</div>
            {h.answers && Object.keys(h.answers).length > 0 && <div className="ff-hint">Answers: {Object.entries(h.answers).map(([k, v]) => `${nodesById.get(k)?.label || k}: ${Array.isArray(v) ? (v.length ? v.join(', ') : 'none') : v}`).join(' · ')}</div>}
            {h.skills && h.skills.length > 0 && <div className="ff-node-skills">{h.skills.map(k => <span key={k} className="ds-pill ds-mono" title={'/' + k}>/{String(k).split(':').pop()}</span>)}</div>}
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
      {live && run?.waitingOn === 'manager' && <p className="ff-hint">The Director is talking to you in its chat</p>}
      {live && run?.managerChatId && openChat && <button type="button" className="ds-btn ds-btn--sm" onClick={() => openChat(run.managerChatId, 'Director')}><Icon name="crown" size={14} />Open the Director's chat</button>}
      {asks.map(a => (
        <div key={a.tokenId} className="ff-actor">
          <div className="ff-actor-head"><Icon name="ask" size={14} />{a.prompt}</div>
          {live && <>
            <textarea className="ds-area ds-area--side" rows={2} placeholder="Optional note" value={note} onChange={e => setNote(e.target.value)} />
            <div className="ff-btnrow">{a.replies.map(r => <button type="button" key={r.id} className="ds-btn ds-btn--sm" disabled={!!busy} onClick={() => act({ action: 'ask', tokenId: a.tokenId, replyId: r.id, note }, 'ask')}>{r.label}</button>)}</div>
          </>}
        </div>
      ))}
      {/* Only while the run takes answers (F232), as Detail has it. */}
      {live && answerable && (run?.tokens || []).filter(t => t.wait).map(t => <WaitCard key={t.id} t={t} busy={busy} act={act} live={going} />)}
      {(run?.findings || []).length > 0 && (
        <details className="ff-more ff-details">
          <summary className="ds-sect__tg"><Icon name="chevron-down" size={12} className="ds-sect__chev" /><span className="ds-sect__t">Review findings: {run.findings.filter(i => i.status === 'open' || i.status === 'claimed').length} open of {run.findings.length}</span></summary>
          {run.findings.map(i => (
            <div key={i.id} className="ff-hint"><b>{i.id}</b> {({ open: 'open', claimed: 'said fixed', closed: 'verified', dismissed: 'dismissed' })[i.status]}{i.blocking ? ' · blocking' : ' · nit'}{i.reopened ? ` · reopened ${i.reopened}x` : ''} · {i.by}: {i.text}{i.where ? ` (${i.where})` : ''}</div>
          ))}
        </details>
      )}
      {live && run?.status === 'crashed' && (
        <div className="ff-actor">
          <div className="ff-actor-head"><Icon name="alert" size={14} />It stopped: {run.crash?.reason}</div>
          <textarea className="ds-area ds-area--side" rows={2} placeholder="Anything the team should know (optional)" value={note} onChange={e => setNote(e.target.value)} />
          <div className="ff-btnrow"><button type="button" className="ds-btn ds-btn--primary ds-btn--sm" disabled={!!busy} onClick={() => act({ action: 'recover', note }, 'recover')}>Recover</button></div>
        </div>
      )}
      {/* Let it carry on only while the run takes it (F207, F232): never on a stopped, crashed or ended run. */}
      {live && answerable && run?.capHit && <div className="ff-actor"><div className="ff-actor-head"><Icon name="alert" size={14} />It reached its limit ({run.capHit.which === 'maxMinutes' ? run.capHit.limit + ' minutes' : run.capHit.limit + ' handoffs'})</div><div className="ff-btnrow"><button type="button" className="ds-btn ds-btn--primary ds-btn--sm" disabled={!!busy} onClick={() => act({ action: 'resume' }, 'resume')}>Let it carry on</button></div>{runLimitsOk && run.caps && <p className="ff-hint">Or raise the limit for this run under Run limits</p>}</div>}
      {err && !chrome && <Alert>{err}</Alert>}
      <p className="ff-hint">{panel ? 'Tap someone at work to read their transcript live; tap a finished step to see what happened there' : "Tap a step to see what happened there and open that person's transcript"}</p>
    </div>
  );

  const timelinePane = () => (
    <div className="ff-pane">
      <div className="ff-timeline">
        {timeline.slice().reverse().map(t => (
          <div key={t.key || t.i} className={'ff-tl-item k-' + t.k + (t.i === n ? ' on' : '') + (t.i > n ? ' future' : '')} onClick={() => setAt(t.i === events.length ? null : t.i)}>
            <span className="ff-tl-time">{hhmm(t.at)}</span>
            <div><div className="ff-tl-main">{t.main}</div>{t.sub && <div className="ff-tl-sub">{t.sub}</div>}</div>
          </div>
        ))}
      </div>
    </div>
  );

  const controls = live && run ? [
    ['running', 'waiting'].includes(run.status) && !run.paused && ['pause', 'Pause'],
    // A crashed run is picked up by Recover (its line under the bar), never Resume (F207).
    run.paused && run.status !== 'crashed' && ['resume', 'Resume'],
    ['running', 'waiting', 'paused', 'crashed', 'finishing'].includes(run.status) && ['stop', 'Stop'],
  ].filter(Boolean) : [];

  const detailCtx = {
    f, run, rec, events, recs: recs.current, timeline, live, going, act, busy, err: chrome && only !== 'detail' ? '' : err, asks, note, setNote, runLimitsOk, openPerson, canOpen: !!(openChat || panel),
    LimitsEditor, RunLimitsEditor, WaitCard, apiFetch,
    onJump: (i) => { if (only === 'detail') return; setAt(i >= events.length ? null : i); setView('live'); },
  };
  if (only === 'detail') return <div ref={rootRef} className="ff-editor ff-viewer ff-viewer--detail"><RunDetail ctx={detailCtx} /></div>;

  // One short id, as the server works it out (F1): r + the id's last four.
  const crTitle = run ? String((run.cr && run.cr.title) || '').trim() : '';
  const shortId = run ? (run.short || (run.view && run.view.short) || '') : '';
  const trig = run && run.trigger;
  const startedFrom = !trig ? '' : trig.cardId ? ' from the kanban card' : trig.name ? ' by the trigger "' + trig.name + '"' : '';
  const caps = run && run.caps;
  const showChat = () => { if (reopenRef.current) reopenRef.current.click(); };
  const full = chrome && !panel;
  const moreItems = [
    ...(slotEl && noChat ? [{ id: 'chat', title: 'The Director\'s chat', icon: 'message-square' }] : []),
    ...(run && run.managerChatId && openChat && !slotEl ? [{ id: 'dchat', title: 'Open the Director\'s chat', icon: 'crown' }] : []),
  ];
  const bar = full && (
    <div className="ds-bar ff-bar">
      {compact
        ? (onClose ? <IB icon="chevron-left" label="Back to the factories" onClick={onClose} /> : null)
        : <Crumbs items={[{ text: 'Factories', onClick: onClose || null, keep: true }, { text: f.name || 'Factory', onClick: onClose || null }, ...(live && !shortId ? [] : [{ text: live ? shortId : 'Replay', mono: live, keep: true }])]} />}
      {/* The change request's title after the short id (F173, WS-7), one line with an ellipsis. */}
      {!compact && crTitle ? <span className="ff-bar__cr" title={crTitle}>{crTitle}</span> : null}
      <span className="ff-runstate"><span className={cx('ds-dot', dot)} aria-hidden="true" />{live ? stateLabel : (shortId ? 'Replay of ' + shortId : 'Replay')}</span>
      <Seg label="Run view" value={view} onChange={setView} items={[{ id: 'live', label: 'Live' }, { id: 'detail', label: 'Detail' }]} />
      <span className="ds-bar__sp" />
      {hasDepts && view === 'live' && !compact && <Btn v="ghost" sm icon="max" className="ff-bar__all" title="Open every department" onClick={() => keepClosed(new Set())}>Open all</Btn>}
      {hasDepts && view === 'live' && !compact && <Btn v="ghost" sm icon="min" className="ff-bar__all" title="Close every department" onClick={() => keepClosed(allDepartments(f))}>Close all</Btn>}
      {run && !compact && view === 'detail' && (
        <span className="ds-bar__meta">
          {run.createdAt ? <span>Started <span className="ds-mono">{dayTime(run.createdAt)}</span>{startedFrom ? <span className="ff-bar__of">{startedFrom}</span> : null}</span> : null}
          {run.createdAt && run.branch ? <span className="ds-bar__sep" /> : null}
          {run.branch ? <span className="ff-bar__tree" title={run.branch}>Worktree <span className="ds-mono">{run.branch}</span></span> : null}
        </span>
      )}
      {run && !compact && view !== 'detail' && (
        <span className="ds-bar__meta">
          <span>Time {elapsed}{maxMs ? <span className="ff-bar__of"> of <span className="ds-mono">{clock(maxMs)}</span></span> : null}</span>
          <span className="ds-bar__sep ff-bar__hand" />
          <span className="ff-bar__hand">Handoffs <span className="ds-mono">{run.handoffs}</span>{caps ? <span className="ff-bar__of"> of <span className="ds-mono">{caps.maxHandoffs}</span></span> : null}</span>
          {run.usage && run.usage.costUsd ? <><span className="ds-bar__sep" /><span className="ds-mono">${run.usage.costUsd.toFixed(2)}</span></> : null}
        </span>
      )}
      {controls.map(([a, label]) => a === 'stop'
        ? <Btn key={a} v="ghost" sm danger icon="stop" disabled={!!busy} onClick={async () => { if (await askStop()) act({ action: 'stop' }, 'stop'); }}>Stop</Btn>
        : <Btn key={a} sm icon={a === 'resume' ? 'play' : 'pause'} disabled={!!busy} onClick={() => { if (a === 'pause' && pauseOpts) { setPauseMenu(v => !v); return; } act({ action: a }, a); }}>{label}</Btn>)}
      {moreItems.length > 0 && <IB icon="more" label="More" onClick={(e) => openMore(e.currentTarget, {
        title: 'Run', items: moreItems,
        onPick: (it) => { if (it.id === 'chat') showChat(); else if (it.id === 'dchat') openChat(run.managerChatId, 'Director'); },
      })} />}
    </div>
  );
  // Panel mode with the host's chrome: the old compact bar, in the system's buttons.
  const panelBar = chrome && panel && (
    <div className="ds-bar ff-bar ff-bar--panel">
      {onClose && <IB icon="chevron-left" label="Back" onClick={onClose} />}
      {chat && <Btn v="primary" sm icon="chevron-left" title="Back to the graph" onClick={() => setChat(null)}>{!compact && 'Graph'}</Btn>}
      <span className="ff-bar__name" title={f.name}>{f.name}</span>
      <span className="ff-runstate"><span className={cx('ds-dot', dot)} aria-hidden="true" />{live ? stateLabel : 'Replay'}</span>
      <span className="ds-bar__sp" />
      <Btn sm v={drawer ? 'primary' : ''} icon="list" title="Details: the run and its timeline" aria-label="Details" onClick={() => setDrawer(v => !v)}>{!compact && 'Details'}</Btn>
      {controls.map(([a, label]) => (
        <Btn key={a} sm v={a === 'stop' ? 'ghost' : ''} danger={a === 'stop'} disabled={!!busy} title={label} aria-label={label}
          onClick={async () => { if (a === 'stop' && !(await askStop())) return; if (a === 'pause' && pauseOpts) { setPauseMenu(v => !v); return; } act({ action: a }, a); }}>
          {compact ? <Icon name={a === 'resume' ? 'play' : a} size={14} /> : label}
        </Btn>
      ))}
    </div>
  );
  const node = sel ? nodesById.get(sel) : null;
  const sidePanel = !slotEl && (
    <div className={'ff-right' + (panel ? ' ff-drawer' + (drawer ? ' open' : '') : '')}>
      <div className="ff-vtabs"><Seg full label="Side panel" value={tab} onChange={setTab} items={[{ id: 'run', label: sel ? 'Step' : 'Run' }, { id: 'timeline', label: 'Timeline' }]} />{panel && <IB icon="x" label="Close the details" onClick={() => { setDrawer(false); setSel(null); }} />}</div>
      <div className="ff-panel">{tab === 'timeline' ? timelinePane() : sel ? nodeInfo() : runInfo()}</div>
    </div>
  );

  return (
    <div ref={rootRef} className={cx('ff-editor', 'ff-viewer', panel && 'ff-panelmode', compact && 'ff-compact', !chrome && 'ff-viewer--bare')}>
      {bar}{panelBar}
      {chrome && pauseMenu && run && !run.paused && (
        <div className="ds-alert ff-alert ff-alert--info ff-barline ff-pause-choice">
          <span className="ds-alert__t">Pause: nobody new starts a step</span>
          <Check checked={pauseReset} onChange={setPauseReset} label="Carry on by itself when usage resets" />
          <Btn sm disabled={!!busy} onClick={() => act({ action: 'pause', mode: 'finish', resumeOnReset: pauseReset }, 'pause')}>Let current steps finish</Btn>
          <Btn v="ghost" sm disabled={!!busy} onClick={() => act({ action: 'pause', mode: 'now', resumeOnReset: pauseReset }, 'pause')}>Stop them now</Btn>
          <IB icon="x" label="Cancel" onClick={() => setPauseMenu(false)} />
        </div>
      )}
      {/* An action the server refused, in its own words, under the bar where the action was (F207). */}
      {chrome && err && <Alert className="ff-barline ff-barerr" onClose={() => setErr('')}>{err}</Alert>}
      {chrome && needsBar}
      {chrome && view === 'live' && strip}
      {view === 'detail' ? (
        <div className="ff-body ff-body--detail"><RunDetail ctx={detailCtx} />{slotEl ? <div ref={slotHost} className="ff-chatcol is-hidden" /> : null}</div>
      ) : (
      <div className="ff-body">
        <div className="ff-canvas" ref={canvasRef}>
          <ReactFlow proOptions={PRO} nodes={flow.nodes} edges={flow.edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} onNodesChange={onNodesChange}
            nodesDraggable={false} nodesConnectable={false} elementsSelectable
            onNodeClick={(_, x) => {
              // A department's frame picks its manager; the Director's frame is the whole factory.
              if (x.type === 'dirframe') return;
              if (x.type === 'frame') { setSel(x.data.managerNodeId); setTab('run'); if (panel) setDrawer(true); return; }
              const who = rosterOf(x.data?.node);
              const working = x.data?.live && (x.data.live.dot === 'live' || x.data.live.dot === 'warn');
              const chatId = live && run && who && working ? (who === MANAGER_ID ? run.managerChatId : run.employees?.[who]?.chatId) : '';
              if ((panel || slotEl) && chatId) { openPerson(chatId, names.get(who) || 'Chat'); return; }
              setSel(x.id); setTab('run'); if (panel) setDrawer(true);
            }} onPaneClick={() => setSel(null)}
            fitView fitViewOptions={fitOptions(canvasW || Math.max(0, window.innerWidth - (slotEl ? 420 : 380)), {}, outRoom)} minZoom={0.15} maxZoom={2} colorMode="dark" deleteKeyCode={null}
            onMoveStart={(e) => { if (e) handMoved.current = true; if (e && follow) setFollow(false); }}>
            <Background gap={16} size={1} />
            {!panel && showsMap(canvasW || Math.max(0, window.innerWidth - (slotEl ? 420 : 380))) && <MiniMap position="top-right" pannable zoomable nodeColor={miniColor} nodeStrokeWidth={0} maskColor="rgba(14,15,17,0.7)" />}
          </ReactFlow>
          <Markers />
          <Legend narrow={panel || (canvasW > 0 && canvasW < NARROW)} />
          {decor && live && <OutCard out={decor.out} returns={decor.returns} moving={!!going} narrow={canvasW > 0 && canvasW < NARROW} onPick={(id) => { setSel(id); setTab('run'); if (panel) setDrawer(true); }} />}
          <ZoomStrip width={canvasW} bottom={outRoom}>
            {live && <button type="button" className="ff-ib" title="Go to the current step" aria-label="Go to the current step" disabled={!activeKey} onClick={goCurrent}><Icon name="pin" size={14} /></button>}
            {live && <button type="button" className="ff-ib" title="Follow the work: keep the view on where people are working" aria-label="Follow the work" aria-pressed={follow} onClick={() => setFollow(v => !v)}><Icon name="eye" size={14} /></button>}
            {live && <span className="ff-zoom-sep" aria-hidden="true" />}
          </ZoomStrip>
          {slotEl && node && <div className="ff-stepcard" role="dialog" aria-label="Step">{nodeInfo()}</div>}
        </div>
        {panel && chat && (
          <div className="ff-chatover">
            {/* The chat page brings its own header; its back arrow comes back here. */}
            <iframe key={chat.chatId} src={'/chat/' + encodeURIComponent(chat.chatId) + '?in=graph'} title={chat.name} />
          </div>
        )}
        {slotEl ? <div ref={slotHost} className={cx('ff-chatcol', noChat && 'is-hidden')} /> : sidePanel}
      </div>
      )}
      {events.length > 1 && !panel && view === 'live' && (
        <div className="ff-replay">
          <IB icon="chevron-left" label="Step back" disabled={n <= 1} onClick={() => setAt(Math.max(1, n - 1))} />
          <input type="range" min={1} max={events.length} value={n} style={{ '--ff-at': (events.length > 1 ? ((n - 1) / (events.length - 1)) * 100 : 100) + '%' }} onChange={e => { const v = +e.target.value; setAt(v >= events.length ? null : v); }} aria-label="Replay" />
          <IB icon="chevron-right" label="Step forward" disabled={live} onClick={() => setAt(n + 1 >= events.length ? null : n + 1)} />
          <span className="ff-replay-label">{live ? 'Live' : <><span className="ds-mono">{hhmm(events[n - 1]?.at)}</span> · <span className="ds-mono">{n}/{events.length}</span></>}</span>
          {!live && <Btn sm onClick={() => setAt(null)}>Back to live</Btn>}
        </div>
      )}
      {moreMenu}
    </div>
  );
}

export function Viewer(props) {
  return <ReactFlowProvider><Inner {...props} /></ReactFlowProvider>;
}
