/**
 * factory-view.js — the run view's model, worked out once on the server
 * (docs/build/redesign-7a.md 1.5.2, 1.5.3, D3): one line for a run's row, the
 * figures, the tree of the Director, its departments and branches, what is
 * out, the returns to read, what waits on the person, and each department's
 * state. Web, the compact chat page and Android draw it as it is, so they
 * show the same rows in the same words. Pure: no I/O and no clock; the runner
 * passes `now` and the times it saw (factory-runner.js summary()).
 * Its `working` is true only while somebody is at work on a step: a client's
 * pulse on a run follows it alone.
 *
 * Capability 'factory-run-view'. scripts/test-factory-view.mjs holds this
 * module's output equal to scripts/fixtures/factory-view/*.json.
 *
 * Words carry no clock times: a server's time zone is not the person's, so a
 * time goes in a field of its own (`at`, `finishedAt`, `since`) for the
 * client to show.
 *
 * runView(state, live):
 *   state  the engine's run (factory-engine.js), its snapshot normalised
 *   live   what the runner knows besides:
 *     now           ms
 *     short         the run's short id ("r7", the runner's numberRuns()), copied into the view
 *     status        the run's status as the summary shows it
 *     time          { activeMs, since (ISO while the clock runs, else ''), maxMinutes }
 *     maxHandoffs   the run's handoff cap (with what it was raised by)
 *     costUsd
 *     chats         { employeeId: chatId }
 *     tokenSince    { tokenId: ms } since when each token is where it is
 *     seqAt         { historySeq: ISO } when this server saw each history line
 *     resting       [tokenIds] steps whose person is not in a turn (waiting for a seat, a PC, the person): their dots are still
 *     permissions   the requests in flight, each with its decider resolved
 *     ownPermissions the Director's own requests waiting in its chat for the person: [{ requestId, tool, summary }]
 *     gatekeeper    the Gatekeeper is on
 *     capHit        { which, limit } | null
 *     crash         { reason } | null
 *     pcsAway       [{ name, employees: [names], overdue }]
 *     secretsLocked [names] the run needs a PIN for
 *     parentBranch  the branch a merge goes into ("Merged into dev")
 */

import { MANAGER_ID, branchTree, branchesOf, rosterOfNode, shownName, shownLabel } from './factory-model.js';
import { branchesIn, personOf } from './factory-engine.js';
import { ruleForRequest } from './factory-permissions.js';

const cut = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const upper = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const ENDED = new Set(['stopped', 'failed', 'crashed', 'merged', 'kept', 'discarded', 'finished']);

/** What every part reads: names, labels, the branch tree, the seats. */
function context(state, live = {}) {
  const f = state.snapshot;
  const nodes = new Map(f.nodes.map(n => [n.id, n]));
  const roster = new Map(f.roster.map(r => [r.id, r]));
  const tree = branchTree(f);
  const out = new Map();
  for (const e of f.edges) if (e.kind !== 'note') out.set(e.source + '|' + (e.sourceHandle || 'out'), e);
  const who = (id) => shownName(roster.get(id)) || (id === MANAGER_ID ? 'Director' : id || '');
  const label = (n) => (!n ? '' : shownLabel(n) || who(rosterOfNode(n)) || n.type);
  const deptName = (id) => { const n = nodes.get(id); const r = n && roster.get(rosterOfNode(n)); return (r && r.department) || label(n); };
  const seats = new Map((state.tokens.length ? branchesIn(state) : []).map(s => [s.nodeId, s]));
  const status = live.status || state.status;
  // A still run (paused, ended, finishing): nothing ticks and live dots are parked.
  const still = !(status === 'running' || status === 'waiting');
  // Stopped, failed or crashed: whatever was at work stopped where it was.
  const ended = status === 'stopped' || status === 'failed' || status === 'crashed';
  return { f, state, live, nodes, roster, tree, out, who, label, deptName, seats, status, still, ended };
}

const seatToken = (c, nodeId) => { const s = c.seats.get(nodeId); return s ? c.state.tokens.find(t => t.id === s.tokenId) : null; };
const branchTokens = (c, home, id) => c.state.tokens.filter(t => t.branch && t.branch.home === home && t.branch.id === id);
const queued = (c, home) => (c.state.returns && c.state.returns[home]) || [];
/** The department a branch of `home` leads into: the manager node, or ''. */
const deptOf = (c, home, id) => { const e = c.out.get(home + '|' + id); const n = e && c.nodes.get(e.target); return n && n.type === 'manager' && n.employeeId ? n.id : ''; };
const finishedOnce = (c, id) => c.state.history.some(h => h.type === 'handoff' && h.nodeId === id && h.finish);
const sinceOf = (c, t) => (!c.still && t && c.live.tokenSince && c.live.tokenSince[t.id]) || undefined;
const atOf = (c, h) => (h && c.live.seqAt && c.live.seqAt[h.seq]) || '';
const lastLine = (c, pred) => { for (let i = c.state.history.length - 1; i >= 0; i--) if (pred(c.state.history[i])) return c.state.history[i]; return null; };
const homeName = (c, home) => (home === c.tree.director ? 'the Director' : c.who(rosterOfNode(c.nodes.get(home))));
const asking = (c, who) => (c.live.permissions || []).some(p => p.employeeId === who) || (who === MANAGER_ID && (c.live.ownPermissions || []).length > 0);
const branchName = (c, home, id) => { const b = branchesOf(c.nodes.get(home)).find(x => x.id === id); return b ? b.name || b.id : id; };
/** A branch as the person knows it: the department it leads to, else its own name. */
const shownBranch = (c, home, id) => { const d = deptOf(c, home, id); return d ? c.deptName(d) : branchName(c, home, id); };

/** A return's kind word. */
const whatOf = (c, home, ret) => (ret.escalation ? 'Escalation' : deptOf(c, home, ret.branch) ? 'Finish' : 'Return');

/** What one token is doing: { words, tone, dot }. */
function tokenWords(c, t) {
  const n = c.nodes.get(t.nodeId);
  const p = personOf(c.state, t);
  const name = c.who(p);
  if (c.ended) return { words: `Stopped at ${c.label(n)}`, tone: '', dot: '', ask: t.status === 'ask' };
  if (t.status === 'ask') return { words: 'Ask me waits for your answer', tone: 'warn', dot: 'warn', ask: true };
  // A Wait step: a still dot (it may wait for hours; nothing pulses), its timer kept.
  if (t.status === 'wait') return { words: `Waiting at ${c.label(n)}`, tone: '', dot: 'parked' };
  if (t.status === 'join') return { words: `Waiting at ${c.label(n)}`, tone: '', dot: 'idle' };
  if (p && asking(c, p)) return { words: `${name} waits for a permission`, tone: 'warn', dot: 'warn' };
  if (t.status === 'answer') return { words: `${name}, deciding ${c.label(n)}`, tone: '', dot: turnDot(c, t) };
  // A job handed out: as live as whoever does it.
  if (t.status === 'delegated') { const job = c.state.tokens.find(x => x.delegatedBy === t.id); return { words: `${name}, on a job`, tone: '', dot: job && tokenWords(c, job).dot !== 'live' ? 'parked' : 'live' }; }
  return { words: `${name}, working`, tone: '', dot: turnDot(c, t) };
}
/** Live while that step's person is in a turn; still while they wait for something themselves. */
const turnDot = (c, t) => ((c.live.resting || []).includes(t.id) ? 'parked' : 'live');
/** Is this step being worked on right now: someone working, deciding or on a job? */
const atWork = (c, t) => (t.status === 'work' || t.status === 'answer' || t.status === 'delegated') && tokenWords(c, t).dot === 'live';
/** Is anyone at work in this department: its manager, or a step of its branches, at any depth? */
function deptAtWork(c, id) {
  const seat = seatToken(c, id);
  if (seat && atWork(c, seat)) return true;
  return branchesOf(c.nodes.get(id)).some(b => { const d = deptOf(c, id, b.id); return (d && deptAtWork(c, d)) || branchTokens(c, id, b.id).some(t => atWork(c, t)); });
}
const liveDot = (c, dot) => (dot === 'live' && c.still ? 'parked' : dot);

/** A department's own words while its manager holds its seat: "2 of 3 out, 1 to read". */
function seatWords(c, id) {
  const s = c.seats.get(id);
  if (!s) return '';
  const n = s.list.filter(b => b.out).length;
  const read = s.unread + (seatToken(c, id)?.woke ? 1 : 0);
  if (!n && !read) return s.status === 'idle' ? 'Waiting' : `${c.who(s.rosterId)}, working`;
  return `${n} of ${s.list.length} out${read ? `, ${read} to read` : ''}`;
}

/** The route that sends a department a new round after its Finish led on. */
function routeBack(c, id) {
  const m = c.tree.managers.get(id);
  const inside = new Set([id]);
  const walk = (x) => { for (const b of c.tree.managers.get(x)?.branches || []) for (const y of b.nodes) if (!inside.has(y)) { inside.add(y); if (c.tree.managers.has(y)) walk(y); } };
  walk(id);
  const e = c.f.edges.find(x => x.kind !== 'note' && x.target === id && !inside.has(x.source) && x.source !== m.parent);
  if (!e) return null;
  const src = c.nodes.get(e.source);
  let ans = '';
  if (src && src.type === 'decision') ans = e.sourceHandle === 'yes' ? 'yes' : e.sourceHandle === 'no' ? 'no' : (((src.decision && src.decision.options) || []).find(o => o.id === e.sourceHandle)?.label || '');
  return { edge: e, words: ans ? `a ${ans} sends a new round` : 'it can send a new round' };
}

/** A department whose Finish leads on: { target, next, back }; null when it goes straight back. */
function afterOf(c, id) {
  const m = c.tree.managers.get(id);
  const fin = c.out.get(id + '|finish');
  if (!m || !m.parent || !fin || fin.target === m.parent) return null;
  const target = c.nodes.get(fin.target);
  const on = c.out.get(fin.target + '|out');
  const next = on && on.target !== m.parent ? c.nodes.get(on.target) : null;
  return { target, next, back: routeBack(c, id) };
}

// ─── The run's view ───

export function runView(state, live = {}) {
  const c = context(state, live);
  const waiting = waitingOf(c);
  return {
    ...(live.short ? { short: live.short } : {}),
    ...lineOf(c, waiting),
    // Someone is at work this moment (UAT F209): false while only a Wait, an Ask me, a
    // join or a permission is out, and on a still run. A list's dot pulses on this alone.
    working: !c.still && c.state.tokens.some(t => atWork(c, t)),
    figures: figuresOf(c),
    tree: runTree(c),
    out: outOf(c),
    returns: returnsOf(c),
    waiting,
    departments: departmentsOf(c),
  };
}

/** The list row's part (GET /api/factory-runs): the line and the figures. */
export function listView(view) {
  return { ...(view.short ? { short: view.short } : {}), line: view.line, lineTone: view.lineTone, ...(typeof view.working === 'boolean' ? { working: view.working } : {}), figures: view.figures };
}

function figuresOf(c) {
  const t = c.live.time || {};
  const now = c.live.now || 0;
  const elapsedMs = Math.max(0, Math.round((t.activeMs || 0) + (t.since && now ? Math.max(0, now - Date.parse(t.since)) : 0)));
  const f = { elapsedMs, maxMinutes: t.maxMinutes || 0, handoffs: c.state.handoffs || 0, maxHandoffs: c.live.maxHandoffs || 0, costUsd: Math.round((c.live.costUsd || 0) * 100) / 100 };
  // The live clock's start, worked out from the clock alone, so it is the same
  // value on every answer while the clock runs (clients key on equal data and
  // tick from it); absent once the run is still, when elapsedMs no longer moves.
  if (t.since && !c.still) f.since = Date.parse(t.since) - Math.round(t.activeMs || 0);
  return f;
}

/** Every branch out, at every level, with who holds it. */
function outOf(c) {
  const list = [];
  // A run that ended has nothing out: what was out stopped with it (the tree says where).
  if (c.ended || ENDED.has(c.status)) return list;
  for (const [home] of c.tree.managers) {
    for (const b of branchesOf(c.nodes.get(home))) {
      const toks = branchTokens(c, home, b.id);
      if (!toks.length) continue;
      const t = toks.find(x => x.status === 'work' || x.status === 'answer' || x.status === 'ask') || toks[0];
      const dept = deptOf(c, home, b.id);
      const atDept = dept && t.nodeId === dept;
      const w = atDept ? { words: seatWords(c, dept), tone: '' } : tokenWords(c, t);
      const since = sinceOf(c, t);
      // A branch into a department counts the department's rounds; of: the most it may take,
      // when the route back into it has a round limit (0: no limit).
      const round = dept ? (c.state.deptRounds && c.state.deptRounds[dept]) || 1 : t.branch.round || 1;
      list.push({ home, branch: b.id, name: b.name || b.id, ...(home === c.tree.director ? {} : { dept: c.deptName(home) }), round, of: roundsCap(c, home, b.id),
        step: atDept ? c.deptName(dept) : c.who(personOf(c.state, t)) || c.label(c.nodes.get(t.nodeId)), words: w.words, tone: w.tone || '', ...(since ? { since } : {}) });
    }
  }
  return list;
}

/** The most rounds a department's branch may take: its first and one per allowed return (the route back's round limit), 0 when unlimited. */
function roundsCap(c, home, id) {
  const d = deptOf(c, home, id);
  const back = d && routeBack(c, d);
  // The first round, then one more each time the route back is taken.
  return back && back.edge && back.edge.maxRounds ? back.edge.maxRounds + 1 : 0;
}

/** The return each manager reads now, then those queued for it. */
function returnsOf(c) {
  const list = [];
  for (const [home] of c.tree.managers) {
    const at = (ret) => atOf(c, lastLine(c, h => h.type === 'branch-back' && h.nodeId === home && h.branch === ret.branch));
    const seat = seatToken(c, home);
    const reading = seat && seat.status === 'work' && seat.woke;
    if (reading) list.push({ home, branch: reading.branch, name: reading.name, what: whatOf(c, home, reading), words: `read by ${homeName(c, home)} now`, at: at(reading), reading: true });
    for (const ret of queued(c, home)) list.push({ home, branch: ret.branch, name: ret.name, what: whatOf(c, home, ret), words: `queued for ${homeName(c, home)}`, at: at(ret), reading: false });
  }
  return list;
}

/** One line for a run's row, and its tone. */
function lineOf(c, waiting) {
  const n = waiting.length;
  const st = c.status;
  const s = c.seats.get(c.tree.director);
  const outs = s ? s.list.filter(b => b.out).map(b => shownBranch(c, c.tree.director, b.id)) : [];
  const outWords = outs.length ? `${outs.slice(0, 2).join(' and ')}${outs.length > 2 ? ` and ${outs.length - 2} more` : ''} out` : '';
  if (st === 'crashed') return c.live.crash && c.live.crash.from === 'paused' ? { line: 'Paused, then stopped when Crundi restarted', lineTone: 'bad' } : { line: 'Stopped unexpectedly', lineTone: 'bad' };
  if (st === 'failed') return { line: 'Failed', lineTone: 'bad' };
  if (st === 'stopped') return { line: 'Stopped', lineTone: '' };
  if (st === 'merged') return { line: 'Merged', lineTone: '' };
  if (st === 'kept') return { line: 'Kept on its branch', lineTone: '' };
  if (st === 'discarded') return { line: 'Discarded', lineTone: '' };
  if (st === 'finished') {
    const how = c.state.outcome && c.state.outcome.how;
    const into = c.live.parentBranch ? ` into ${c.live.parentBranch}` : '';
    return { line: how === 'merged' ? `Merged${into}` : how === 'kept' ? 'Kept on its branch' : how === 'discarded' ? 'Discarded' : how === 'undone' ? 'Merge undone' : 'Finished', lineTone: '' };
  }
  if (st === 'finishing') return { line: 'Finished, waiting for your decision', lineTone: 'warn' };
  if (st === 'paused') return { line: n ? `Paused, ${n} waiting on you` : 'Paused', lineTone: n ? 'warn' : '' };
  if (n) return { line: `${n} waiting on you${outWords ? ', ' + outWords : ''}`, lineTone: 'warn' };
  // A department finished and the Director's branch goes on after it: "Web shell finished, Web tester working".
  for (const d of Object.keys(c.state.deptDone || {})) {
    const m = c.tree.managers.get(d);
    const on = m && m.parent === c.tree.director && branchTokens(c, m.parent, m.parentBranch)[0];
    if (on) return { line: `${c.deptName(d)} finished, ${tokenWords(c, on).words.replace(', ', ' ')}`, lineTone: '' };
  }
  if (outWords) return { line: outWords, lineTone: '' };
  const t = c.state.tokens.find(x => x.status === 'work' || x.status === 'answer' || x.status === 'wait');
  if (t) return { line: tokenWords(c, t).words, lineTone: '' };
  return { line: st === 'starting' ? 'Starting' : 'Working', lineTone: '' };
}

/** Where a person works now: their branch at the Director, or their department. */
function placeOf(c, employeeId) {
  const t = c.state.tokens.find(x => personOf(c.state, x) === employeeId && (x.status === 'work' || x.status === 'answer'));
  if (!t || !t.branch) return '';
  return t.branch.home === c.tree.director ? shownBranch(c, t.branch.home, t.branch.id) : c.deptName(t.branch.home);
}

/**
 * The folder a command runs in, when it says so: its own cwd, or a leading
 * "cd apps/web &&". A path inside the run's folders is shown from the
 * worktree down; '' when the request does not say.
 */
function cwdOf(input) {
  const own = typeof input.cwd === 'string' ? input.cwd : '';
  const m = !own && typeof input.command === 'string' ? /^\s*cd\s+("[^"]+"|'[^']+'|[^\s;&|]+)\s*(&&|;)/.exec(input.command) : null;
  let p = own || (m ? m[1].replace(/^["']|["']$/g, '') : '');
  if (!p || p === '.') return '';
  const w = /\/(?:main|[a-z0-9][\w-]*-w\d+)\/(.+)$/.exec(p);   // inside a run's worktree (…/main/apps/web, …/web-w3/apps/web)
  if (p.startsWith('/') && w) p = w[1];
  return cut(p.replace(/\/+$/, ''), 120);
}

/** What waits on the person, first what blocks most. */
function waitingOf(c) {
  const list = [];
  // A run that is over asks nothing (UAT F206); a crashed one only its recovery:
  // its questions are asked again once it is recovered.
  if (c.status !== 'crashed' && ENDED.has(c.status)) return list;
  if (c.status === 'crashed') return [{ kind: 'crash', title: 'The run stopped unexpectedly', sub: cut((c.live.crash && c.live.crash.reason) || 'Recover it to carry on', 160) }];
  for (const p of c.live.permissions || []) {
    if (p.decider !== MANAGER_ID) continue;              // still with a manager below the Director
    if (c.live.gatekeeper && !p.escalated) continue;     // still with the Gatekeeper
    const i = p.input || {};
    const secret = p.kind === 'secret';
    // A command that starts by going into its folder shows without the cd: the folder is `cwd`.
    const cmd = (x) => String(x || '').replace(/^\s*cd\s+("[^"]+"|'[^']+'|[^\s;&|]+)\s*(&&|;)\s*/, '');
    const mono = cut(secret ? i.command : p.toolName === 'Bash' ? cmd(i.command) : i.url || i.file_path || i.notebook_path || i.path || i.pattern || i.query || '', 160);
    const what = secret ? `run a command with the secret "${cut(i.secret, 60)}"` : p.toolName === 'Bash' ? 'run a command'
      : p.toolName === 'WebFetch' ? 'fetch a page' : p.toolName === 'WebSearch' ? 'search the web' : `use ${p.displayName || p.toolName}`;
    const place = placeOf(c, p.employeeId);
    const rule = ruleForRequest(p);
    const cwd = cwdOf(i);
    const why = cwd ? [`In ${cwd}.`] : [];
    if (p.passedBy) why.push(`Passed up by ${p.passedBy}${p.passNote ? `: ${cut(p.passNote, 200)}` : ', who did not decide it.'}`);
    else if (p.gateNote) why.push(`The Gatekeeper passed it on: ${cut(p.gateNote, 200)}`);
    if (secret) why.push('A secret is answered each time.');
    list.push({
      kind: 'permission', id: p.id,
      title: secret ? `Allow the secret "${cut(i.secret, 60)}"` : mono ? `Allow ${mono}` : `Allow ${p.displayName || p.toolName}`,
      mono, sub: [p.employee, place].filter(Boolean).join(', '),
      head: `${p.employee}${place ? `, in ${place},` : ''} wants to ${what}`,
      passedBy: p.passedBy || '', why: why.join(' '), cwd, ...(secret ? { secret: true } : {}),
      canRule: !!rule, ...(rule ? { rule } : {}),
    });
  }
  // The Director's own requests (managerMode normal): they wait in its chat for
  // the person, and are answered there, once (UAT WC-9). id 'own:<requestId>'.
  for (const o of c.live.ownPermissions || []) {
    const bash = o.tool === 'Bash';
    const mono = cut(bash || /^(WebFetch|Read|Write|Edit|Glob|Grep)$/.test(o.tool) ? o.summary || '' : '', 160);
    const name = c.who(MANAGER_ID);
    list.push({
      kind: 'permission', id: 'own:' + o.requestId, own: true,
      title: mono ? `Allow ${mono}` : `Allow ${o.tool}`, mono, sub: name,
      head: `${name} wants to ${bash ? 'run a command' : o.tool === 'WebFetch' ? 'fetch a page' : o.tool === 'WebSearch' ? 'search the web' : `use ${o.tool}`}`,
      passedBy: '', why: 'Its own request, waiting in its chat: answered once.', cwd: '', canRule: false,
    });
  }
  for (const t of c.state.tokens.filter(x => x.status === 'ask')) {
    const n = c.nodes.get(t.nodeId);
    const place = t.branch ? (t.branch.home === c.tree.director ? shownBranch(c, t.branch.home, t.branch.id) : c.deptName(t.branch.home)) : '';
    const prompt = String((n && n.ask && n.ask.prompt) || '');
    // No other and no skip: today's Ask me takes one of its replies (and a note), nothing else.
    list.push({ kind: 'ask', tokenId: t.id, nodeId: t.nodeId, title: cut(prompt.split('\n')[0] || c.label(n), 100), sub: `Ask me${place ? `, ${place} branch` : ''}`,
      head: `${c.label(n)}${place ? `, in ${place},` : ''} asks you`,
      why: `${place ? `The ${place} branch` : 'The run'} waits here until you answer.`,
      ...(t.branch ? { branch: { home: t.branch.home, id: t.branch.id, name: branchName(c, t.branch.home, t.branch.id) } } : {}),
      prompt, replies: ((n && n.ask && n.ask.replies) || []).map(r => ({ id: r.id, label: r.label, hint: '' })) });
  }
  for (const name of c.live.secretsLocked || []) list.push({ kind: 'secret', title: `Unlock "${name}"`, sub: 'Its PIN is needed for the run to go on' });
  const cap = c.live.capHit;
  if (cap) list.push({ kind: 'cap', title: cap.which === 'maxMinutes' ? 'The time limit is reached' : cap.which === 'maxHandoffs' ? 'The handoff limit is reached' : 'A limit is reached',
    sub: cap.limit ? `${cap.which === 'maxMinutes' ? `${cap.limit} minutes` : `${cap.limit} handoffs`}; raise it to carry on` : 'Raise it to carry on' });
  if (c.status === 'finishing') list.push({ kind: 'finish', title: 'Merge, keep or discard the work', sub: 'The run finished; it waits for your decision' });
  for (const a of c.live.pcsAway || []) if (a.overdue) list.push({ kind: 'pc-away', title: `${a.name} is away`, sub: `Holds ${plural((a.employees || []).length, 'step', 'steps')}; run them here instead` });
  return list;
}

/**
 * A department whose manager escalated instead of finishing, as it stands now:
 * 'escalated' (its return is the escalation, waiting or read), 'stopped' (the
 * branch was stopped with it), or ''. A new round sent clears it.
 */
function escalatedDept(c, home, id) {
  const key = home + '|' + id;
  if (branchTokens(c, home, id).length) return '';
  if ((c.state.branchStopped || {})[key]) return 'stopped';
  if ((c.state.branchEscalated || {})[key] || queued(c, home).some(r => r.branch === id && r.escalation)) return 'escalated';
  return '';
}
/** Did this department's manager take a turn at all (a round worked, finished or not)? */
const workedOnce = (c, id) => c.state.history.some(h => h.type === 'handoff' && h.nodeId === id);

/** Each department as it stands. */
function departmentsOf(c) {
  const ended = c.status === 'stopped' || c.status === 'failed' || c.status === 'crashed';
  const list = [];
  for (const [id, m] of c.tree.managers) {
    if (!m.parent || !c.nodes.get(id)?.employeeId) continue;
    const seat = seatToken(c, id);
    const done = c.state.deptDone && c.state.deptDone[id];
    const once = finishedOnce(c, id);
    const esc = escalatedDept(c, m.parent, m.parentBranch);
    const round = (c.state.deptRounds && c.state.deptRounds[id]) || (seat || done || once || esc || workedOnce(c, id) ? 1 : 0);
    let state = 'not-started', after = null;
    if (seat) state = seat.status === 'idle' ? 'waiting' : 'working';
    else if (esc === 'stopped') state = 'stopped';
    else if (esc) state = 'escalated';
    else if (done) {
      const fin = c.out.get(id + '|finish');
      if (fin && branchTokens(c, m.parent, m.parentBranch).length) { state = 'after'; after = { nodeId: fin.target, label: c.label(c.nodes.get(fin.target)) }; } else state = 'finished';
    } else if (once) state = 'finished';
    else if (branchTokens(c, m.parent, m.parentBranch).length) state = 'out';   // sent, not yet with its manager
    if (ended && (state === 'working' || state === 'waiting' || state === 'after' || state === 'out')) state = 'stopped';
    const fl = (state === 'finished' || state === 'after') && lastLine(c, h => (h.type === 'dept-finish' && h.nodeId === id) || (h.type === 'handoff' && h.nodeId === id && h.finish));
    list.push({ nodeId: id, name: c.deptName(id), manager: c.who(m.rosterId), state, round, finishedAt: fl ? atOf(c, fl) : '', after });
  }
  return list;
}

// ─── The tree (1.5.3) ───

function row(r) {
  return { id: r.id, parent: r.parent || '', level: r.level, kind: r.kind, icon: r.icon, name: r.name, k: r.k || '', sub: r.sub || '', subTone: r.subTone || '',
    ...(r.state ? { state: { dot: r.state.dot || '', ...(r.state.since ? { since: r.state.since } : {}), text: r.state.text || '', tick: !!r.state.tick, tag: r.state.tag || '' } } : {}),
    open: r.open !== false, target: r.target || {} };
}
const STEP_ICON = { decision: 'decide', wait: 'wait', join: 'join', ask: 'ask', employee: 'user', manager: 'crown' };

function runTree(c) {
  const rows = [];
  const dir = c.tree.director;
  if (!dir) return rows;
  const chat = (who) => (c.live.chats && c.live.chats[who]) || '';
  const at = (t) => { const p = personOf(c.state, t); return { ...(p && chat(p) ? { chatId: chat(p) } : {}), nodeId: t.nodeId, ...(t.status === 'ask' ? { tokenId: t.id } : {}) }; };

  // The Director.
  {
    const seat = seatToken(c, dir) || c.state.tokens.find(t => t.nodeId === dir && !t.branch);
    let sub = '', dot = '', since, tick = false;
    if (c.ended) { sub = c.status === 'crashed' ? 'Stopped unexpectedly' : c.status === 'failed' ? 'Failed' : 'Stopped'; dot = c.status === 'stopped' ? '' : 'bad'; }
    else if (c.status === 'finishing' || (seat && seat.status === 'finished')) { sub = 'Finished'; dot = 'idle'; tick = true; }
    else if (seat && seat.status === 'idle') {
      const s = c.seats.get(dir);
      const outs = s ? s.list.filter(b => b.out).map(b => shownBranch(c, dir, b.id)) : [];
      sub = outs.length ? `Waiting for ${outs.join(', ')}` : 'Waiting'; dot = 'idle';
    } else if (seat && (seat.status === 'work' || seat.status === 'answer')) {
      const w = seat.woke;
      const perm = asking(c, MANAGER_ID);
      sub = perm ? 'Waits for a permission' : w ? `Reading ${shownBranch(c, dir, w.branch)}'s ${w.escalation ? 'escalation' : deptOf(c, dir, w.branch) ? 'Finish' : 'return'}` : 'Working';
      dot = perm ? 'warn' : liveDot(c, turnDot(c, seat)); since = sinceOf(c, seat);
    } else if (ENDED.has(c.status)) {
      const fine = !(c.status === 'failed' || c.status === 'crashed' || c.status === 'stopped');
      sub = fine ? 'Finished' : 'Stopped'; dot = fine ? 'idle' : ''; tick = fine;
    }
    rows.push(row({ id: 'dir', level: 0, kind: 'director', icon: 'crown', name: c.who(MANAGER_ID), sub, state: { dot, since, tick }, target: { ...(chat(MANAGER_ID) ? { chatId: chat(MANAGER_ID) } : {}), nodeId: dir } }));
  }

  if (!branchesOf(c.nodes.get(dir)).length) {
    // A factory without branches: its steps at work, under the Director.
    for (const t of c.state.tokens) {
      if (t.nodeId === dir || t.status === 'finished' || t.status === 'idle') continue;
      const n = c.nodes.get(t.nodeId);
      const w = tokenWords(c, t);
      rows.push(row({ id: 'step:' + t.id, parent: 'dir', level: 1, kind: w.ask ? 'ask' : 'step', icon: STEP_ICON[n?.type] || 'flask', name: c.label(n), sub: w.words, subTone: w.tone,
        state: { dot: liveDot(c, w.dot), since: w.dot === 'idle' ? undefined : sinceOf(c, t) }, target: at(t) }));
    }
    return rows;
  }

  const branchRow = (home, b, parent, level) => {
    const key = home + '|' + b.id;
    const toks = branchTokens(c, home, b.id);
    const first = c.out.get(key);
    const round = (c.state.branchRounds || {})[key] || 0;
    const seat = seatToken(c, home);
    const base = { id: `branch:${home}/${b.id}`, parent, level, kind: 'branch', icon: 'branch', name: b.name || b.id, target: { nodeId: first ? first.target : home } };
    if (toks.length) {
      const t = toks.find(x => x.status === 'work' || x.status === 'answer' || x.status === 'ask') || toks[0];
      const w = tokenWords(c, t);
      return row({ ...base, ...(w.ask ? { kind: 'ask', icon: 'ask' } : {}), k: w.ask ? '' : `round ${t.branch.round || round || 1}`,
        sub: toks.length > 1 ? `${toks.length} steps at work` : w.words, subTone: w.tone, state: { dot: liveDot(c, w.dot), since: w.dot === 'idle' ? undefined : sinceOf(c, t) }, target: at(t) });
    }
    if (queued(c, home).some(r => r.branch === b.id)) return row({ ...base, k: 'back', sub: `Queued for ${homeName(c, home)}`, state: { dot: 'unread', text: 'Unread' } });
    if (seat && seat.status === 'work' && seat.woke && seat.woke.branch === b.id) return row({ ...base, k: 'back', sub: `Read by ${homeName(c, home)} now`, state: { dot: atWork(c, seat) ? liveDot(c, 'live') : 'parked' } });
    if ((c.state.branchStopped || {})[key]) return row({ ...base, k: `round ${round}`, sub: 'Stopped when its manager escalated', subTone: 'bad', state: { dot: 'bad' } });
    if ((c.state.branchEscalated || {})[key]) return row({ ...base, k: `round ${round}`, sub: 'Escalated, not back with its work done', subTone: 'warn', state: { dot: 'warn' } });
    if (round) return row({ ...base, k: `round ${round}`, sub: 'Back, read', state: { dot: 'idle', tick: true } });
    return row({ ...base, sub: 'Not sent yet', state: { dot: 'parked' } });
  };

  const deptRows = (id, home, b, parent, level) => {
    const rid = 'dept:' + id;
    const seat = seatToken(c, id);
    const done = c.state.deptDone && c.state.deptDone[id];
    const dr = (c.state.deptRounds && c.state.deptRounds[id]) || 0;
    const on = done ? branchTokens(c, home, b.id)[0] : null;
    const once = finishedOnce(c, id);
    const who = rosterOfNode(c.nodes.get(id));
    // Its manager escalated instead of finishing: the round was worked, not done (UAT WC-8).
    const esc = escalatedDept(c, home, b.id);
    let sub = 'Not started', subTone = '', st = { dot: 'parked' };
    if (seat && c.ended) { sub = 'Stopped'; st = { dot: '' }; }
    else if (seat) { sub = seatWords(c, id); st = { dot: deptAtWork(c, id) ? liveDot(c, 'live') : 'parked' }; }
    else if (on) { sub = `Finished; ${c.ended ? 'stopped at ' + c.label(c.nodes.get(on.nodeId)) : tokenWords(c, on).words.replace(', ', ' ')}`; st = { dot: c.ended ? '' : liveDot(c, tokenWords(c, on).dot) }; }
    else if (esc === 'stopped') { sub = 'Stopped when its manager escalated'; subTone = 'bad'; st = { dot: 'bad' }; }
    else if (esc) { sub = queued(c, home).some(r => r.branch === b.id) ? `Escalated; queued for ${homeName(c, home)}` : 'Escalated, not back with its work done'; subTone = 'warn'; st = { dot: 'warn' }; }
    else if (done || once) { sub = 'Finished'; st = { dot: 'idle', tick: true }; }
    rows.push(row({ id: rid, parent, level, kind: 'department', icon: 'crown', name: c.deptName(id), k: dr > 1 ? `round ${dr}` : '', sub, subTone, state: st, target: { nodeId: id } }));
    // Inside its frame: its manager, its branches, the step after its Finish.
    let msub = '', mst = { dot: 'parked' };
    if (seat && c.ended) msub = 'Stopped';
    else if (seat && seat.status === 'idle') msub = 'Waiting for its branches';
    else if (seat) {
      const q = queued(c, id).map(r => r.name);
      const perm = asking(c, who);
      msub = (perm ? 'Waits for a permission' : seat.woke ? `Reading ${seat.woke.name}'s ${seat.woke.escalation ? 'escalation' : 'return'}` : 'Working') + (q.length ? `; ${q.join(', ')} queued` : '');
      mst = { dot: perm ? 'warn' : liveDot(c, turnDot(c, seat)), since: sinceOf(c, seat) };
    } else if (esc && !c.ended) { msub = `Escalated in round ${dr || 1}`; mst = { dot: 'warn' }; }
    else if (done || once) { msub = `Finished round ${(done && done.round) || dr || 1}`; mst = { dot: 'idle', tick: true }; }
    rows.push(row({ id: 'mgr:' + id, parent: rid, level: level + 1, kind: 'manager', icon: 'crown', name: c.who(who), k: 'manager', sub: msub, state: mst, target: { ...(chat(who) ? { chatId: chat(who) } : {}), nodeId: id } }));
    branchRows(id, rid, level + 1);
    const af = afterOf(c, id);
    if (af) {
      const back = af.back && af.back.edge;
      const used = back ? (c.state.edgeCounts || {})[back.id] || 0 : 0;
      const tag = back && back.maxRounds ? (used ? `${used} of ${back.maxRounds}` : `max ${back.maxRounds}`) : '';
      const then = [af.next ? `then ${c.label(af.next)}` : '', af.back ? af.back.words : ''].filter(Boolean).join(', ');
      const name = `After Finish: ${c.label(af.target)}`;
      if (on) {
        const w = tokenWords(c, on);
        rows.push(row({ id: 'after:' + id, parent: rid, level: level + 1, kind: 'after', icon: 'flask', name, sub: w.words + (then ? `; ${then}` : ''), subTone: w.tone,
          state: { dot: liveDot(c, w.dot), since: w.dot === 'idle' ? undefined : sinceOf(c, on), tag }, target: at(on) }));
      } else {
        rows.push(row({ id: 'after:' + id, parent: rid, level: level + 1, kind: 'after', icon: 'flask', name, sub: upper(then), state: { dot: 'parked', tag }, target: { nodeId: af.target.id } }));
      }
    }
  };

  const branchRows = (home, parent, level) => {
    for (const b of branchesOf(c.nodes.get(home))) {
      const d = deptOf(c, home, b.id);
      if (d) deptRows(d, home, b, parent, level);
      else rows.push(branchRow(home, b, parent, level));
    }
  };
  branchRows(dir, 'dir', 1);
  return rows;
}

// ─── The definition's read view (GET /api/factories/get, `tree`) ───

/** The same rows for a factory definition, with no state; `sub` names the people. */
export function definitionTree(f) {
  const c = context({ snapshot: f, tokens: [], history: [], status: 'draft' });
  const rows = [];
  const dir = c.tree.director;
  if (!dir) return rows;
  const people = (home, id) => {
    const b = c.tree.managers.get(home)?.branches.find(x => x.id === id);
    const names = [];
    for (const x of b ? b.nodes : []) { const n = c.nodes.get(x); const w = n && n.type !== 'manager' && rosterOfNode(n); if (w && !names.includes(c.who(w))) names.push(c.who(w)); }
    return names;
  };
  const headcount = (id) => {
    const set = new Set([rosterOfNode(c.nodes.get(id))]);
    const walk = (x) => { for (const b of c.tree.managers.get(x)?.branches || []) for (const y of b.nodes) { const n = c.nodes.get(y); const w = n && rosterOfNode(n); if (w) set.add(w); if (y !== x && c.tree.managers.has(y)) walk(y); } };
    walk(id);
    return set.size;
  };
  const bs = branchesOf(c.nodes.get(dir));
  rows.push(row({ id: 'dir', level: 0, kind: 'director', icon: 'crown', name: c.who(MANAGER_ID), sub: [bs.length ? plural(bs.length, 'branch', 'branches') : '', plural(f.roster.length, 'person', 'people')].filter(Boolean).join(', '), target: { nodeId: dir } }));
  const branchRows = (home, parent, level) => {
    for (const b of branchesOf(c.nodes.get(home))) {
      const d = deptOf(c, home, b.id);
      if (!d) {
        const names = people(home, b.id);
        const e = c.out.get(home + '|' + b.id);
        rows.push(row({ id: `branch:${home}/${b.id}`, parent, level, kind: 'branch', icon: 'branch', name: b.name || b.id, sub: names.length > 1 ? `${names.slice(0, -1).join(', ')}, then ${names.at(-1)}` : names[0] || '', target: { nodeId: e ? e.target : home } }));
        continue;
      }
      const rid = 'dept:' + d;
      const who = rosterOfNode(c.nodes.get(d));
      const own = branchesOf(c.nodes.get(d));
      rows.push(row({ id: rid, parent, level, kind: 'department', icon: 'crown', name: c.deptName(d), sub: [c.who(who), own.length ? plural(own.length, 'branch', 'branches') : '', plural(headcount(d), 'person', 'people')].filter(Boolean).join(', '), target: { nodeId: d } }));
      rows.push(row({ id: 'mgr:' + d, parent: rid, level: level + 1, kind: 'manager', icon: 'crown', name: c.who(who), k: 'manager', target: { nodeId: d } }));
      branchRows(d, rid, level + 1);
      const af = afterOf(c, d);
      if (af) {
        const back = af.back && af.back.edge;
        const then = [af.next ? `then ${c.label(af.next)}` : '', af.back ? af.back.words + (back && back.maxRounds ? ` (max ${back.maxRounds})` : '') : ''].filter(Boolean).join(', ');
        rows.push(row({ id: 'after:' + d, parent: rid, level: level + 1, kind: 'after', icon: 'flask', name: `After Finish: ${c.label(af.target)}`, sub: upper(then), target: { nodeId: af.target.id } }));
      }
    }
  };
  branchRows(dir, 'dir', 1);
  return rows;
}

/**
 * A Kanban card's run (O3): { id, short, status, line, tone }. tone is ""
 * running, "warn" waiting on the person, "bad" failed or crashed, "over"
 * finished or stopped.
 */
export function cardRun(summary) {
  const v = summary.view || {};
  const st = summary.status;
  const tone = st === 'failed' || st === 'crashed' ? 'bad' : ENDED.has(st) || st === 'finishing' ? (st === 'finishing' ? 'warn' : 'over') : v.lineTone === 'warn' ? 'warn' : '';
  return { id: summary.id, short: summary.short || v.short || '', status: st, line: v.line || '', tone };
}
