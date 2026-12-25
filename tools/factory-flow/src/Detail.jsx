// The run's Detail (3.5): Handoffs, Department history with its lanes,
// Rounds, Run limits with the permission modes, Cost and usage, Merge
// result, and what needs the person. Drawn from the run as it stands (the
// summary and the journal); nothing here keeps a timer: the lanes are an SVG
// drawn once per change of the data.
import { useState, useMemo, useEffect, Fragment } from 'react';
import { MANAGER_ID, branchesOf } from '../../../src/factory-model.js';
import { departments, stepName } from './convert.js';
import { Icon } from './icons.jsx';
import { hhmm } from './live.js';
import { RunClock, runFigures, clock } from './tick.jsx';
import { useWidth } from './canvas.jsx';
import { openDiff } from './Diff.jsx';
import { cx, Btn, Seg, Sect, Stat, MLine, MSeg, Alert, SelectField, usePhone, OptTiles, ask } from './ui.jsx';

const hm = hhmm;
// Every duration in the one shape (F194): m:ss under an hour, h:mm:ss from an hour.
const dur = (ms) => (ms > 0 ? clock(ms) : '');
const money = (n) => '$' + (Number(n) || 0).toFixed(2);

const FILTERS = [{ id: 'all', label: 'All' }, { id: 'sent', label: 'Sent' }, { id: 'back', label: 'Back' }, { id: 'you', label: 'Needs you' }];
const KIND_ICON = { handoff: 'send', finish: 'flag', escalate: 'alert-triangle', crash: 'alert-circle', you: 'alert-triangle', ask: 'ask', merged: 'branch', start: 'play', info: 'circle', department: 'crown' };
const KIND_TONE = { finish: 'ok', escalate: 'warn', crash: 'bad', you: 'warn', ask: 'warn', merged: 'ok' };
const isBack = (t) => t.k === 'finish' || !!t.back || /came back|merged into|finished/i.test(t.main || '');
const matches = (t, filter) => filter === 'all' || (filter === 'sent' && t.k === 'handoff') || (filter === 'back' && isBack(t)) || (filter === 'you' && ['escalate', 'you', 'ask', 'crash'].includes(t.k));

/**
 * The branches' rounds through the run: [{ home, branch, name, round, from,
 * to, failed, unread }] and the managers' turns [{ home, at }], from the
 * journal (each history entry dated by the event that made it).
 */
export function roundsOf(events, recs) {
  const rounds = [], turns = [];
  const open = new Map();
  for (let i = 0; i < events.length; i++) {
    const before = recs[i], after = recs[i + 1];
    if (!after || !after.state) continue;
    const seq = (before && before.state && before.state.seq) || 0;
    const at = events[i].at;
    for (const h of after.state.history || []) {
      if (!(h.seq > seq)) continue;
      const key = h.nodeId + '|' + h.branch;
      if (h.type === 'branch-out') { const r = { home: h.nodeId, branch: h.branch, name: h.name || h.branch, round: h.round, from: at, to: 0, failed: false, unread: false, message: h.message || '' }; rounds.push(r); open.set(key, r); }
      if (h.type === 'branch-back') { const r = open.get(key); if (r) { r.to = at; r.failed = !!h.escalated; r.unread = true; r.after = h.from || h.after || ''; open.delete(key); } }
      if (h.type === 'handoff' && h.nodeId) { turns.push({ home: h.nodeId, at }); for (const r of rounds) if (r.home === h.nodeId && r.to && r.to <= at) r.unread = false; }
    }
  }
  return { rounds, turns };
}

/** How a run ended, in Android's words (FactoryRun.kt OutcomeCard). */
function endWords(o, run) {
  const parent = (run && run.parentBranch) || 'its branch', branch = (run && run.branch) || 'its branch';
  if (o.how === 'merged' || o.how === 'auto') return 'Merged into ' + parent + ' as one commit ' + String(o.commit || '').slice(0, 7);
  if (o.how === 'undone') return 'Undone. ' + parent + ' is back where it was; the work is kept on ' + branch + '.';
  if (o.how === 'kept') return 'Kept on the branch ' + branch + '. Nothing was merged.';
  if (o.how === 'discarded') return 'Discarded. The worktree and branch are gone.';
  return o.how;
}

/** The lanes (3.5): one per row (the manager, then each branch), bars per round, a time axis with "now" at the right. */
function Lanes({ M, f, rounds, turns, now, start, live, waitKeys }) {
  // Drawn at 1:1 (F28): the box's own width, so names stay 12 and the axis mono 11.
  const [boxRef, boxW] = useWidth();
  const node = f.nodes.find(n => n.id === M);
  const list = branchesOf(node);
  const rows = [{ id: '', name: node && node.employeeId ? stepName(f, node) : 'Director' }, ...list.map(b => ({ id: b.id, name: b.name || 'Branch' }))];
  const mine = rounds.filter(r => r.home === M), myTurns = turns.filter(t => t.home === M);
  const times = [...mine.flatMap(r => [Date.parse(r.from), r.to ? Date.parse(r.to) : now]), ...myTurns.map(t => Date.parse(t.at))].filter(Number.isFinite);
  // The axis starts at the run's start (F211), whether or not anything went out yet.
  const t0 = Number.isFinite(start) && start > 0 ? Math.min(start, ...times) : times.length ? Math.min(...times) : now - 3600000, t1 = Math.max(now, ...times, t0 + 60000);
  const W = Math.max(240, boxW > 0 ? boxW - 24 : 560), L = 96, R = 8, top = 22, gap = 32, H = top + rows.length * gap + 18;
  const x = (t) => L + (W - L - R) * ((t - t0) / (t1 - t0));
  // As many times on the axis as there is room for (one per 96 px, 2 to 5), and never the same time twice.
  const nT = Math.max(2, Math.min(5, Math.floor((W - L) / 96) + 1));
  const ticks = Array.from({ length: nT }, (_, i) => t0 + (t1 - t0) * (i / (nT - 1)));
  const tickWords = ticks.map((t, i) => (i === nT - 1 && live ? 'now' : hm(new Date(t).toISOString())));
  return (
    <div className="ff-lanes" ref={boxRef}>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="The department's rounds over time">
        {rows.map((row, i) => {
          const y = top + i * gap;
          return (
            <g key={row.id || 'm'}>
              <text x={0} y={y + 4} className="ff-lanes__name">{row.name.length > 14 ? row.name.slice(0, 13) + '…' : row.name}</text>
              <line x1={L} x2={W - R} y1={y} y2={y} className="ff-lanes__rule" />
              {!row.id && myTurns.map((t, j) => <rect key={j} x={x(Date.parse(t.at)) - 6} y={y - 5} width={12} height={10} rx={2} className="ff-lanes__turn" />)}
              {row.id && mine.filter(r => r.branch === row.id).map((r, j) => {
                const a = x(Date.parse(r.from)), b = Math.max(a + 4, x(r.to ? Date.parse(r.to) : now));
                const tone = !r.to ? (!live ? 'done' : waitKeys && waitKeys.has(r.home + '|' + r.branch) ? 'wait' : 'live') : 'done';
                return (
                  <g key={j}>
                    <text x={a} y={y - 8} className="ff-lanes__r">r{r.round}</text>
                    <rect x={a} y={y - 4} width={b - a} height={8} rx={4} className={'ff-lanes__bar ff-lanes__bar--' + tone} />
                    {r.failed ? <line x1={b} x2={b} y1={y - 6} y2={y + 6} className="ff-lanes__fail" /> : null}
                    {r.unread && !r.failed ? <circle cx={b + 6} cy={y} r={3} className="ff-lanes__unread" /> : null}
                  </g>
                );
              })}
            </g>
          );
        })}
        {ticks.map((t, i) => (i > 0 && tickWords[i] === tickWords[i - 1] ? null
          : <text key={i} x={i === nT - 1 ? W - R : x(t)} y={H - 2} textAnchor={i === 0 ? 'start' : i === nT - 1 ? 'end' : 'middle'} className="ff-lanes__axis">{tickWords[i]}</text>))}
      </svg>
    </div>
  );
}

/**
 * ctx: { f, run, rec, events, recs, timeline, live, act, busy, err, onJump,
 * asks, note, setNote, runLimitsOk, openPerson, LimitsEditor, RunLimitsEditor, WaitCard, pausedText }.
 */
export function RunDetail({ ctx }) {
  const { f, run, rec, events, recs, timeline, live, act, busy, err } = ctx;
  const phone = usePhone();
  const narrow = usePhone('(max-width: 1279px)');
  const [filter, setFilter] = useState('all');
  const [change, setChange] = useState(false);
  const [open, setOpen] = useState(() => new Set(['rounds', 'limits', 'cost', 'merge']));
  const tg = (id) => setOpen(o => { const x = new Set(o); if (x.has(id)) x.delete(id); else x.add(id); return x; });
  const deps = useMemo(() => [...departments(f).values()], [f]);
  const director = f.nodes.find(n => n.type === 'manager' && !n.employeeId);
  const { rounds, turns } = useMemo(() => roundsOf(events, recs), [events, recs.length]);
  const deptOptions = [...(director && branchesOf(director).length ? [{ value: director.id, label: 'The Director\'s branches' }] : []), ...deps.map(d => ({ value: d.id, label: stepName(f, f.nodes.find(n => n.id === d.id)) }))];
  const [dept, setDept] = useState('');
  const M = dept || (deptOptions.find(o => rounds.some(r => r.home === o.value)) || deptOptions[0] || {}).value || '';
  // "now" for the lanes and the figures: the run's last change, so a still run draws the same each time.
  const now = Date.parse((run && run.updatedAt) || (events.length ? events[events.length - 1].at : '')) || Date.parse(rec && rec.state && rec.state.createdAt) || 0;
  const mine = rounds.filter(r => r.home === M);
  const Mnode = f.nodes.find(n => n.id === M);
  // A run that is over (stopped, failed, merged…) has nothing out and nothing to answer (F62, F206).
  const alive = !!run && ['starting', 'running', 'waiting', 'paused', 'crashed', 'finishing'].includes(run.status);
  const answerable = !!run && ['running', 'waiting', 'paused'].includes(run.status);
  const outNow = alive ? mine.filter(r => !r.to) : [];
  const lastBack = mine.filter(r => r.to).pop();
  const toRead = mine.filter(r => r.to && r.unread).length;
  const branchesN = branchesOf(Mnode).length;
  const deptCost = (() => {
    const by = (run && run.usage && run.usage.byEmployee) || {};
    const d = departments(f).get(M);
    const people = new Set((d ? [M, ...d.members] : [M]).map(id => f.nodes.find(n => n.id === id)).filter(Boolean).map(n => n.employeeId || (n.type === 'manager' ? MANAGER_ID : '')).filter(Boolean));
    let c = 0; for (const p of people) c += (by[p] && by[p].costUsd) || 0; return c;
  })();
  const shown = timeline.slice().reverse().filter(t => matches(t, filter));
  const caps = run && run.caps;
  const fig = runFigures(run);
  const usage = run && run.usage;
  const loops = (run && run.loops) || [];
  const costBy = (() => {
    const by = (usage && usage.byEmployee) || {};
    const rows = [{ id: '', name: 'Director', people: new Set([MANAGER_ID]) }];
    for (const d of deps) { const M2 = f.nodes.find(n => n.id === d.id); rows.push({ id: d.id, name: stepName(f, M2), people: new Set([...d.own, d.id].map(id => f.nodes.find(n => n.id === id)).filter(Boolean).map(n => n.employeeId).filter(Boolean)) }); }
    const placed = new Set(rows.flatMap(r => [...r.people]));
    for (const id of Object.keys(by)) if (!placed.has(id)) rows[0].people.add(id);
    const out = rows.map(r => ({ ...r, cost: [...r.people].reduce((a, p) => a + ((by[p] && by[p].costUsd) || 0), 0) }));
    const max = Math.max(0.0001, ...out.map(r => r.cost));
    return out.map(r => ({ ...r, pct: (r.cost / max) * 100 }));
  })();
  // Branches whose work waits on the person: their live bar is drawn in --warn.
  const waitKeys = new Set(((run && run.view && run.view.out) || []).filter(o => o.tone === 'warn').map(o => o.home + '|' + o.branch));
  const merges = timeline.filter(t => t.k === 'merged' || /merged into|did not merge|conflicted/i.test(t.main || ''));
  const finishing = live && run && run.status === 'finishing';
  // How the run ended (run.outcome.how: merged, auto, undone, kept, discarded), and what may still be done about it.
  const ended = run && run.outcome && run.outcome.how ? run.outcome : null;
  const canUndo = live && !!ended && (ended.how === 'merged' || ended.how === 'auto');
  // The diff needs the run's worktree (F199): the server says so (canDiff); without the field, not once the run has ended kept, undone, merged or discarded (F230).
  const told = run && (typeof run.canDiff === 'boolean' ? run.canDiff : run.view && typeof run.view.canDiff === 'boolean' ? run.view.canDiff : null);
  const canDiff = !!run && !!run.branch && (told != null ? told : !((ended && ['merged', 'auto', 'undone', 'kept', 'discarded'].includes(ended.how)) || ['merged', 'discarded'].includes(run.status)));
  // Permission requests waiting on the person (F202): the Director's own, and the team's that came all the way up.
  const perms = answerable ? ((run.view && run.view.waiting) || []).filter(w => w.kind === 'permission') : [];
  // The run's changes, read when asked (F199).
  const showDiff = () => openDiff({ branch: run.branch, load: () => ctx.apiFetch('/api/factory-runs/diff?id=' + encodeURIComponent(run.id)).then(r => r.json()).then(j => (
    j && j.ok ? { text: j.diff || '', truncated: !!j.truncated } : { error: (j && j.error) || 'The diff could not be read' })) });

  const handoffs = (
    <section className="ff-dpanel ff-dpanel--handoffs">
      <Sect title="Handoffs" n={timeline.length} right={phone
        ? <Btn v="ghost" sm onClick={() => setFilter(FILTERS[(FILTERS.findIndex(x => x.id === filter) + 1) % FILTERS.length].id)}>{FILTERS.find(x => x.id === filter).label}</Btn>
        : <Seg label="Show" value={filter} onChange={setFilter} items={FILTERS} />} />
      <div className="ff-hrows">
        {!shown.length && <p className="ff-hint">{filter === 'all' ? 'Nothing has happened yet' : 'None of these yet'}</p>}
        {shown.map((t, i) => (
          <button key={t.key || t.i} type="button" className="ff-hrow" title="Show the run at this point" onClick={() => ctx.onJump(t.i)}>
            <span className={cx('ff-hrow__t', 'ds-mono', i === 0 && filter === 'all' && 'is-new')}>{hm(t.at)}</span>
            <Icon name={KIND_ICON[t.k] || 'circle'} size={13} className={t.tone ? 'ff-tone-' + t.tone : KIND_TONE[t.k] ? 'ff-tone-' + KIND_TONE[t.k] : ''} />
            <span className="ff-hrow__body">
              <span className="ff-hrow__main">{t.who && t.who.length ? <>{t.who.map((w, j) => <Fragment key={j}>{j ? <span className="ff-hrow__to"> to </span> : null}<b>{w}</b></Fragment>)} <span className={cx('ff-hrow__kind', t.tone && 'ff-tone-' + t.tone)}>{t.kind}</span></> : t.main}</span>
              {t.sub || (t.who && t.what) ? <span className="ff-hrow__sub">{t.who && t.what ? [t.what, t.sub].filter(Boolean).join(': ') : t.sub}</span> : null}
            </span>
          </button>
        ))}
      </div>
    </section>
  );

  const history = (
    <section className="ff-dpanel">
      {/* The list beside the title, or on the phone on its own line under it: at 360 the two do not fit on one (O-5). */}
      <Sect title="Department history" right={deptOptions.length && !phone ? <SelectField size={28} label="Department" value={M} onChange={setDept} options={deptOptions} /> : null} />
      {deptOptions.length && phone ? <SelectField label="Department" value={M} onChange={setDept} options={deptOptions} /> : null}
      {!deptOptions.length ? <p className="ff-hint">This factory has no departments or branches</p> : (
        <>
          <p className="ff-dline">{Mnode ? stepName(f, Mnode) : ''}{outNow.length ? ', out since ' + hm(outNow[0].from) : !alive && mine.length ? ', nothing is out now' + (lastBack ? ', last back ' + hm(lastBack.to) : '') : lastBack ? ', last back ' + hm(lastBack.to) : ', not started'}</p>
          <div className="ds-stats ff-dstats">
            <Stat bare k="Branches out" v={String(outNow.length)} of={' of ' + branchesN} />
            <Stat bare k="To read" v={String(toRead)} />
            <Stat bare k="Cost" v={money(deptCost)} />
          </div>
          <Lanes M={M} f={f} rounds={rounds} turns={turns} now={now} start={Date.parse((run && run.createdAt) || (rec && rec.state && rec.state.createdAt) || '')} live={live && !!run && ['running', 'waiting'].includes(run.status)} waitKeys={waitKeys} />
          <Sect title="Rounds" n={mine.length} open={open.has('rounds')} onToggle={() => tg('rounds')} />
          {open.has('rounds') && (
            <div className="ff-rrows">
              {!mine.length && <p className="ff-hint">No round has gone out yet</p>}
              {mine.slice().reverse().map((r, i) => (
                <div key={i} className="ff-rrow">
                  <span className={cx('ds-dot', !r.to ? (alive ? 'ds-dot--ok' : 'ds-dot--parked') : r.failed ? 'ds-dot--bad' : r.unread ? 'ds-dot--unread' : 'ds-dot--parked')} aria-hidden="true" />
                  <span className="ff-rrow__body"><b>{r.name}, round {r.round}</b><span className="ff-rrow__sub">{r.failed ? 'Escalated' : r.to ? (r.unread ? 'Back, unread' : 'Back, read') : alive ? 'Out now' : 'Was out when the run ended'}{r.message ? ': ' + r.message : ''}</span></span>
                  <span className="ff-rrow__t ds-mono">{hm(r.from)}{r.to ? ' ' + dur(Date.parse(r.to) - Date.parse(r.from)) : ''}</span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );

  const limits = (
    <section className="ff-dpanel">
      <Sect title="Run limits" open={open.has('limits')} onToggle={() => tg('limits')} right={live && alive && run && (ctx.runLimitsOk || run.limits) ? <Btn v="ghost" sm onClick={() => setChange(!change)}>{change ? 'Done' : 'Change'}</Btn> : null} />
      {open.has('limits') && (
        <div className="ff-lims">
          {fig.maxMs > 0 && <div className="ff-lim"><span title="Time">Time</span><MLine pct={(fig.elapsedMs / fig.maxMs) * 100} /><span className="ds-mono"><RunClock run={run} going={!!ctx.going} className="ff-timer ff-timer--in" /> of {clock(fig.maxMs)}</span></div>}
          {caps && <div className="ff-lim"><span title="Handoffs">Handoffs</span><MLine pct={(caps.handoffs / Math.max(1, caps.maxHandoffs)) * 100} /><span className="ds-mono">{caps.handoffs} of {caps.maxHandoffs}</span></div>}
          {loops.map(l => (
            <div key={l.edgeId} className="ff-lim"><span title={l.from + ' to ' + l.to}>{l.from} to {l.to}</span>
              {l.maxRounds > 0 && l.maxRounds <= 12 ? <MSeg n={l.maxRounds} done={Math.min(l.used, l.maxRounds)} cur={l.used < l.maxRounds ? l.used : -1} tone={l.used >= l.maxRounds ? 'warn' : ''} /> : <MLine pct={l.maxRounds ? (l.used / l.maxRounds) * 100 : 0} />}
              <span className="ds-mono">{l.maxRounds ? l.used + ' of ' + l.maxRounds : l.used + ', no limit'}</span></div>
          ))}
          {run && run.limits && <div className="ff-lim"><span title="Usage">Usage</span><MLine pct={0} mark={run.limits.pauseAt5h} /><span className="ds-mono">pause at {run.limits.pauseAt5h}%</span></div>}
          {change && live && alive && run && run.limits && <ctx.LimitsEditor startOpen limits={run.limits} busy={busy} onSave={(l) => act({ action: 'limits', limits: l }, 'limits')} />}
          {change && live && alive && ctx.runLimitsOk && run && run.caps && Array.isArray(run.loops) && <ctx.RunLimitsEditor startOpen loops={run.loops} caps={run.caps} busy={busy} onSave={(b) => act({ action: 'runLimits', ...b }, 'runLimits')} />}
          {run && (
            <div className="ff-modes">
              {/* The same tiles and words as Android's (3.5). */}
              <span className="ds-label">The Director's own actions</span>
              <OptTiles label="The Director's own actions" value={run.managerMode === 'bypass' ? 'bypass' : 'normal'} disabled={!live || !alive || !!busy} onChange={(v) => act({ action: 'managerMode', mode: v }, 'managerMode')}
                items={[{ id: 'normal', title: 'Ask me', desc: 'It asks before it acts' }, { id: 'bypass', title: 'I trust the Director', desc: 'It acts without asking' }]} />
              <span className="ds-label">The team's actions</span>
              <OptTiles label="The team's actions" value={run.teamMode === 'bypass' ? 'bypass' : 'ask'} disabled={!live || !alive || !!busy} onChange={(v) => act({ action: 'teamMode', mode: v }, 'teamMode')}
                items={[{ id: 'ask', title: 'Ask the Director', desc: 'Requests go up to it' }, { id: 'bypass', title: 'Bypass too', desc: 'The team acts without asking' }]} />
            </div>
          )}
        </div>
      )}
    </section>
  );

  const cost = (
    <section className="ff-dpanel">
      <Sect title="Cost and usage" open={open.has('cost')} onToggle={() => tg('cost')} />
      {open.has('cost') && (
        <div className="ff-cost">
          <div className="ff-cost__big"><span className="ds-mono">{money(usage && usage.costUsd)}</span><span className="ff-hint">so far, {(usage && usage.turns) || 0} turns in {(usage && usage.chats) || 0} chats{usage && usage.activeMs ? ', ' + dur(usage.activeMs) + ' at work' : ''}</span></div>
          {costBy.filter(r => r.cost > 0 || !r.id).map(r => <div key={r.id || 'dir'} className="ff-lim"><span title={r.name}>{r.name}</span><MLine pct={r.pct} /><span className="ds-mono">{money(r.cost)}</span></div>)}
        </div>
      )}
    </section>
  );

  const needs = live && run && (
    <>
      {err && <Alert>{err}</Alert>}
      {run.status === 'crashed' && (
        <div className="ff-actor">
          <div className="ff-actor-head"><Icon name="alert-circle" size={14} className="ff-tone-bad" />It stopped: {run.crash?.reason}</div>
          <textarea className="ds-area ds-area--side" rows={2} placeholder="Anything the team should know (optional)" value={ctx.note} onChange={e => ctx.setNote(e.target.value)} />
          <div className="ff-btnrow"><Btn v="primary" sm disabled={!!busy} onClick={() => act({ action: 'recover', note: ctx.note }, 'recover')}>Recover</Btn></div>
        </div>
      )}
      {answerable && run.capHit && <Alert tone="warn" action={<Btn sm disabled={!!busy} onClick={() => act({ action: 'resume' }, 'resume')}>Let it carry on</Btn>}>It reached its limit ({run.capHit.which === 'maxMinutes' ? run.capHit.limit + ' minutes' : run.capHit.limit + ' handoffs'}){ctx.runLimitsOk && run.caps ? '. Or raise it under Run limits.' : ''}</Alert>}
      {perms.map(p => (
        <div key={p.id} className="ff-actor">
          <div className="ff-actor-head"><Icon name="shield" size={14} className="ff-tone-warn" />{p.head}</div>
          {p.mono ? <pre className="ff-pre ds-mono">{p.mono}</pre> : null}
          {run.managerChatId && ctx.canOpen && <div className="ff-btnrow"><Btn v="primary" sm onClick={() => ctx.openPerson(run.managerChatId, 'Director')}>Answer in the Director's chat</Btn></div>}
        </div>
      ))}
      {(answerable ? ctx.asks || [] : []).map(a => (
        <div key={a.tokenId} className="ff-actor">
          <div className="ff-actor-head"><Icon name="ask" size={14} className="ff-tone-warn" />{a.prompt}</div>
          <textarea className="ds-area ds-area--side" rows={2} placeholder="Optional note" value={ctx.note} onChange={e => ctx.setNote(e.target.value)} />
          <div className="ff-btnrow">{a.replies.map(r => <Btn key={r.id} sm disabled={!!busy} onClick={() => act({ action: 'ask', tokenId: a.tokenId, replyId: r.id, note: ctx.note }, 'ask')}>{r.label}</Btn>)}</div>
        </div>
      ))}
      {answerable && (run.tokens || []).filter(t => t.wait).map(t => <ctx.WaitCard key={t.id} t={t} busy={busy} act={act} live={live && ['running', 'waiting'].includes(run.status)} />)}
    </>
  );

  const findings = (run && run.findings) || [];
  const findingsSect = findings.length > 0 && (
    <section className="ff-dpanel">
      <Sect title="Review findings" n={findings.filter(i => i.status === 'open' || i.status === 'claimed').length} open={open.has('findings')} onToggle={() => tg('findings')} />
      {open.has('findings') && (
        <div className="ff-rrows">
          {findings.map(i => (
            <div key={i.id} className="ff-rrow">
              <span className={cx('ds-dot', i.status === 'open' ? (i.blocking ? 'ds-dot--bad' : 'ds-dot--warn') : i.status === 'claimed' ? 'ds-dot--warn' : 'ds-dot--parked')} aria-hidden="true" />
              <span className="ff-rrow__body"><b>{i.id} {({ open: 'open', claimed: 'said fixed', closed: 'verified', dismissed: 'dismissed' })[i.status]}{i.blocking ? ', blocking' : ', nit'}{i.reopened ? ', reopened ' + i.reopened + 'x' : ''}</b><span className="ff-rrow__sub">{i.by}: {i.text}{i.where ? ' (' + i.where + ')' : ''}</span></span>
            </div>
          ))}
        </div>
      )}
    </section>
  );

  const merge = (
    <section className="ff-dpanel">
      <Sect title="Merge result" n={merges.length || null} open={open.has('merge')} onToggle={() => tg('merge')} />
      {open.has('merge') && (
        <div className="ff-rrows">
          {finishing && (
            <Alert tone="warn" icon="flag" action={run.managerChatId ? <Btn sm onClick={() => ctx.openPerson(run.managerChatId, 'Director')}>Open the result</Btn> : null}>
              Done. Merge it, ask for changes, keep the branch or discard it: the result is in the Director's chat.
            </Alert>
          )}
          {finishing && (
            <div className="ff-btnrow">
              <Btn v="primary" sm disabled={!!busy} onClick={() => act({ action: 'finish', choice: 'merge' }, 'finish')}>Merge into {run.parentBranch || 'the base'}</Btn>
              <Btn sm disabled={!!busy} onClick={async () => { const note = await ask({ title: 'What should change?', input: true, placeholder: 'The changes the Director should make', yes: 'Request changes' }); if (note && note.trim()) act({ action: 'finish', choice: 'changes', note: note.trim() }, 'finish'); }}>Request changes</Btn>
              <Btn v="ghost" sm disabled={!!busy} onClick={() => act({ action: 'finish', choice: 'keep' }, 'finish')}>Keep the branch</Btn>
              <Btn v="ghost" sm danger disabled={!!busy} onClick={async () => { if (await ask({ title: 'Discard this run\'s work?', body: 'The worktree and its branch are deleted', yes: 'Discard', danger: true })) act({ action: 'finish', choice: 'discard' }, 'finish'); }}>Discard</Btn>
            </div>
          )}
          {merges.slice().reverse().map((t, i) => (
            <div key={t.key || i} className="ff-rrow">
              <span className={cx('ds-dot', t.k === 'escalate' ? 'ds-dot--bad' : 'ds-dot--ok')} aria-hidden="true" />
              <span className="ff-rrow__body"><b>{t.main}</b>{t.sub ? <span className="ff-rrow__sub">{t.sub}</span> : null}</span>
              <span className="ff-rrow__t ds-mono">{hm(t.at)}</span>
            </div>
          ))}
          {/* The final row: the run branch into its parent, and how it ended (the same words as Android's). */}
          {!finishing && (
            <div className="ff-rrow">
              <span className={cx('ds-dot', ended ? (ended.how === 'discarded' ? 'ds-dot--parked' : 'ds-dot--ok') : 'ds-dot--parked')} aria-hidden="true" />
              <span className="ff-rrow__body"><b>Run branch into {(run && run.parentBranch) || 'its branch'}</b><span className="ff-rrow__sub">{ended ? endWords(ended, run) : 'Not yet'}</span></span>
            </div>
          )}
          {ended && ended.summary ? <p className="ff-hint">{ended.summary}</p> : null}
          {(canUndo || canDiff) && (
            <div className="ff-btnrow">
              {canUndo && <Btn sm icon="rotate-ccw" disabled={!!busy} onClick={async () => { if (await ask({ title: 'Undo the merge?', body: (run.parentBranch || 'The branch') + ' goes back where it was; the work stays on ' + run.branch, yes: 'Undo', icon: 'rotate-ccw' })) act({ action: 'finish', choice: 'undo' }, 'finish'); }}>Undo</Btn>}
              {canDiff && <Btn v="ghost" sm icon="branch" onClick={showDiff}>Open the diff</Btn>}
            </div>
          )}
          {run && run.branch && <p className="ff-hint">Worktree branch <span className="ds-mono">{run.branch}</span></p>}
        </div>
      )}
    </section>
  );


  if (phone) {
    return (
      <div className="ff-detail ff-detail--phone">
        <div className="ds-stats ff-dstats3">
          <Stat stack k="Time" v={run ? <RunClock run={run} going={!!ctx.going} className="ff-timer ff-timer--in" /> : clock(0)} of={fig.maxMs ? ' of ' + clock(fig.maxMs) : ''} />
          <Stat stack k="Handoffs" v={String(caps ? caps.handoffs : (rec && rec.state.handoffs) || 0)} of={caps ? " of " + caps.maxHandoffs : ""} />
          <Stat stack k="Cost" v={money(usage && usage.costUsd)} />
        </div>
        {needs}
        {history}
        {handoffs}
        {limits}
        {cost}
        {findingsSect}
        {merge}
      </div>
    );
  }
  return (
    <div className={cx('ff-detail', narrow && 'ff-detail--two')}>
      <div className="ff-dcol">{handoffs}</div>
      {narrow ? (
        <div className="ff-dcol">{needs}{history}{limits}{cost}{findingsSect}{merge}</div>
      ) : (
        <>
          <div className="ff-dcol">{history}</div>
          <div className="ff-dcol ff-dcol--side">{needs}{limits}{cost}{findingsSect}{merge}</div>
        </>
      )}
    </div>
  );
}
