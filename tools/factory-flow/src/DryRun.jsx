import { waitText } from './nodes.jsx';
import { useState, useMemo } from 'react';
import * as E from '../../../src/factory-engine.js';
import { shownLabel } from '../../../src/factory-model.js';
import { Icon } from './icons.jsx';
import { togglePick, picksFor } from './convert.js';
import { Btn, Alert, Check, PanelHead } from './ui.jsx';
import { dryStep, dryActors, dryFactory } from './dryStep.js';

/**
 * Walk the flow without Claude: the real engine, with you answering for
 * whoever has the work. Shows what each step would be asked, rejects a
 * handoff the way an employee's would be rejected, counts loop rounds on the
 * canvas, and logs what would happen (who starts, workspaces, merges), in the
 * route's own words (dryStep.js, src/factory-dryrun.js).
 */
export function DryRun({ f, run, setRun, valid, onClose }) {
  const [answers, setAnswers] = useState({});
  const [notes, setNotes] = useState({});
  const [error, setError] = useState('');
  const [log, setLog] = useState([]);
  const [noChange, setNoChange] = useState(false);
  const [sends, setSends] = useState({});   // tokenId -> the branches that manager is about to send out
  const { names } = useMemo(() => dryFactory(f), [f]);
  const nodes = new Map(f.nodes.map(n => [n.id, n]));

  const step = (action) => {
    const res = dryStep(f, run, action, log);
    if (!res.ok) { setError(res.error); return; }
    setError('');
    setRun(res.run);
    setAnswers({}); setNotes({}); setSends({});
    setLog(res.log);
  };

  if (!run) {
    return (
      <div className="ff-pane">
        <PanelHead icon="flask" name="Dry run" role="no Claude, nothing spent" roleTone="muted" onClose={onClose} />
        <div className="ff-pbody">
        <p className="ff-hint">Walk through the flow by hand, answering for each person, before spending anything on Claude. The canvas shows where the work is and how many rounds each loop has used.</p>
        {!valid && <Alert>Fix the problems first: a factory that cannot run cannot be walked either</Alert>}
        <Btn sm icon="play" disabled={!valid} onClick={() => step({ type: 'start' })}>Start a dry run</Btn>
        {error && <Alert>{error}</Alert>}
        </div>
      </div>
    );
  }

  // A manager waiting for its branches is listed too: it may send another branch out meanwhile, as in a real run.
  const active = dryActors(run, names).map(a => a.token);
  const finished = run.status === 'finishing';

  return (
    <div className="ff-pane">
      <PanelHead icon="flask" name="Dry run" role={'Handoffs ' + run.handoffs + (run.status === 'waiting' ? ', waiting for you' : '')} roleTone="muted" onClose={onClose} />
      <div className="ff-pbody">
      <div className="ff-btnrow"><Btn v="ghost" sm icon="x" onClick={() => { setRun(null); setLog([]); setError(''); }}>End the dry run</Btn></div>
      {finished && <Alert tone="ok" icon="check">Finished: the Director would now present the result</Alert>}
      {active.map(t => <div key={t.id}>{Actor({ t })}</div>)}
      {error && <Alert>{error}</Alert>}
      {log.length > 0 && <pre className="ff-log ds-mono">{log.join('\n')}</pre>}
      </div>
    </div>
  );

  function Actor({ t }) {
    const node = nodes.get(t.nodeId);
    if (t.status === 'wait') {
      const two = node.wait.kind === 'command' || node.wait.kind === 'signal';
      return (
        <div key={t.id} className="ff-actor">
          <div className="ff-actor-head"><Icon name="clock" size={14} />{node.label || 'Wait'}: {waitText(node.wait)}</div>
          <div className="ff-btnrow">
            <Btn sm onClick={() => step({ type: 'waitDone', tokenId: t.id, outcome: 'done', detail: 'in the dry run' })}>{two ? 'Done' : 'Time passes'}</Btn>
            {two && <Btn sm onClick={() => step({ type: 'waitDone', tokenId: t.id, outcome: 'timeout', detail: 'in the dry run' })}>Timed out</Btn>}
          </div>
        </div>
      );
    }
    if (t.status === 'ask') {
      return (
        <div className="ff-actor">
          <div className="ff-actor-head"><Icon name="ask" size={14} />You are asked: {node.ask.prompt}</div>
          <textarea className="ds-area ds-area--side" rows={2} placeholder="Optional note" value={notes.__ask || ''} onChange={e => setNotes({ ...notes, __ask: e.target.value })} />
          <div className="ff-btnrow">{node.ask.replies.map(r => <Btn key={r.id} sm onClick={() => step({ type: 'askReply', tokenId: t.id, replyId: r.id, note: notes.__ask || '' })}>{r.label}</Btn>)}</div>
        </div>
      );
    }
    const req = E.requirements(run, t.id);
    const who = names.get(req.who) || req.who;
    const B = req.branches || null;
    const waiting = !!req.waiting;
    // Only this manager's own picks (two managers may be listed at once).
    const mine = B ? picksFor(sends, t.id, B.list) : [];
    const send = (extra = {}) => {
      const payload = { summary: 'Dry run step', answers, notes, ...(B && mine.length && !extra.finish ? { send: mine.map(id => ({ branch: id, message: 'Dry run' })) } : {}), ...extra };
      step({ type: 'handoff', tokenId: t.id, payload, noChange });
    };
    return (
      <div className="ff-actor">
        <div className="ff-actor-head"><Icon name={req.who === 'manager' ? 'crown' : 'user'} size={14} />{who} {waiting ? 'is waiting for its branches' : t.status === 'answer' ? 'is asked to decide' : 'has the work'}{node?.label && shownLabel(node) !== who ? ' · ' + shownLabel(node) : ''}</div>
        {req.route && Route({ item: req.route })}
        {B && (
          <div className="ff-q">
            <div className="ff-q-text">{waiting ? 'Send another branch out meanwhile?' : 'Which branches go out now?'}{B.unread ? ` (${B.unread} more return${B.unread === 1 ? '' : 's'} to read after this)` : ''}</div>
            <div className="ff-btnrow">
              {B.list.map(b => (
                <button type="button" key={b.id} disabled={b.out} aria-pressed={mine.includes(b.id)} className="ds-pill ds-pill--edge ff-pill-btn ff-choice-pill" title={b.out ? 'Still out' : ''}
                  onClick={() => setSends(prev => togglePick(prev, t.id, b.id))}>{b.name}{b.out ? ` · out, round ${b.round}` : b.stopped ? ` · stopped in round ${b.round}` : b.escalated ? ` · escalated in round ${b.round}` : b.round ? ` · back (${b.round})` : ''}</button>
              ))}
            </div>
            {B.list.filter(b => mine.includes(b.id) && b.route).map(b => <div key={b.id} className="ff-q-next">{Route({ item: b.route })}</div>)}
            <p className="ff-hint">{waiting ? 'It is woken when a branch comes back. Meanwhile it may send out a branch that is not out.' : 'Send none to keep waiting for the ones that are out. Finish is refused while a branch is out or a return is unread.'}</p>
          </div>
        )}
        {!req.route && !B && <p className="ff-hint">No decisions here</p>}
        {req.noteTargets.map(n => (
          <input key={n.key} className="ds-field__input ff-dr-input" placeholder={`Optional note for ${n.to}${n.label ? ' (' + n.label + ')' : ''}`} value={notes[n.key] || ''} onChange={e => setNotes({ ...notes, [n.key]: e.target.value })} />
        ))}
        <div className="ff-btnrow">
          <Btn sm disabled={waiting && !mine.length} onClick={() => send()}>{B ? (mine.length ? 'Send out' : 'Wait') : 'Hand off'}</Btn>
          {req.canFinish && !waiting && <Btn sm onClick={() => send({ finish: true })}>Finish</Btn>}
          {req.mode === 'work' && !waiting && req.who !== 'manager' && <Btn v="ghost" sm onClick={() => step({ type: 'escalate', tokenId: t.id, reason: 'Stuck in the dry run' })}>Escalate</Btn>}
        </div>
        {req.who !== 'manager' && t.status === 'work' && !B && <Check checked={noChange} onChange={setNoChange} label="Pretend nothing changed in the code (tests the no-progress check)" />}
      </div>
    );
  }

  function Route({ item }) {
    if (!item) return null;
    // A route can need a note AND lead on to another question.
    const note = item.requireNote ? NoteBox({ item }) : null;
    if (!item.decision) {
      const to = item.to || {};
      return (
        <>
          {note}
          <p className="ff-hint">Then: {to.name || to.answeredBy ? (to.type === 'decision' ? `${to.answeredBy} is asked "${to.label}"` : to.name) : to.label || to.type}{item.maxRounds ? ` (round ${Math.min(item.used + 1, item.maxRounds)} of ${item.maxRounds})` : ''}</p>
        </>
      );
    }
    const d = item.decision;
    const cur = answers[d.id];
    const handles = d.kind === 'yesno' ? ['yes', 'no'] : d.options.map(o => o.id);
    const label = (h) => d.kind === 'yesno' ? (h === 'yes' ? 'Yes' : 'No') : d.options.find(o => o.id === h)?.label;
    const picked = d.kind === 'many' ? (Array.isArray(cur) ? cur : (cur === undefined && d.lastPicks ? d.lastPicks : [])) : cur;
    const toggle = (h) => {
      if (d.kind !== 'many') return setAnswers({ ...answers, [d.id]: h });
      const s = new Set(picked); s.has(h) ? s.delete(h) : s.add(h);
      setAnswers({ ...answers, [d.id]: [...s] });
    };
    const chosen = d.kind === 'many' ? (picked.length ? picked : ['none']) : picked ? [picked] : [];
    return (
      <div className="ff-q">
        {note}
        <div className="ff-q-text">{d.question || d.label}</div>
        <div className="ff-btnrow">
          {handles.map(h => { const on = d.kind === 'many' ? picked.includes(h) : cur === h; return <button type="button" key={h} aria-pressed={on} className="ds-pill ds-pill--edge ff-pill-btn ff-choice-pill" onClick={() => toggle(h)}>{label(h)}</button>; })}
          {d.kind === 'many' && <button type="button" aria-pressed={Array.isArray(cur) && !cur.length} className="ds-pill ds-pill--edge ff-pill-btn ff-choice-pill" onClick={() => setAnswers({ ...answers, [d.id]: [] })}>None</button>}
        </div>
        {d.kind === 'many' && d.lastPicks && cur === undefined && <p className="ff-hint">Last time's picks are used unless you change them</p>}
        {chosen.map(h => {
          const b = d.branches.find(x => x.answer === h);
          return b && b.next ? <div key={h} className="ff-q-next">{Route({ item: b.next })}</div> : null;
        })}
      </div>
    );
  }

  function NoteBox({ item }) {
    return <input className="ds-field__input ff-dr-input" placeholder={`Required: ${item.noteLabel || 'a note'}`} value={notes[item.edgeId] || ''} onChange={e => setNotes({ ...notes, [item.edgeId]: e.target.value })} />;
  }
}
