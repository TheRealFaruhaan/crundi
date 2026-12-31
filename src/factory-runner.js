/**
 * factory-runner.js — runs factories: worktrees, sessions, handoffs.
 *
 * The engine (factory-engine.js) decides where control goes; this module
 * makes it happen. It owns:
 *
 *   - the run worktree and the branch worktrees (factory-git.js)
 *   - one chat per person: the Director is an ordinary visible chat, employees
 *     are background chats kept out of the workbench (claude-ui.js, through
 *     the `agents` adapter so tests can stand in a fake team)
 *   - the factory_handoff and factory_permission tools
 *   - stalls (nudge once, then escalate), caps, pause and the usage limit
 *   - recovery after a crash, by hand or automatically
 *   - the reachability collector
 *   - one run per project
 *
 * ─── Durable by journal ───
 *
 * Everything that changes a run is an event, appended to
 * <dataDir>/factory-runs/<runId>/events.jsonl and flushed to disk BEFORE it
 * takes effect (commit()). The run is the fold of its events
 * (factory-journal.js); run.json is a cache of it. At boot a run is read from
 * the cache if it is whole and up to date, else rebuilt by replaying the
 * journal; a half-written last line from a crash is ignored.
 *
 * Effects are recorded as pending when the event that caused them is
 * written, and ticked off by an `effect-done` event carrying their result.
 * Each one is safe to repeat (a branch worktree is found again by its id, a
 * merge already made is a no-op), so after a crash the run finishes exactly
 * what was left.
 *
 * Not journaled, because it dies with the process and is rebuilt on recovery:
 * which chat belongs to whom, who is busy, queued steps, permission requests
 * in flight (`live`).
 *
 * Work for one run is serialised through a promise chain, so two employees in
 * parallel branches handing off at the same moment are routed one after the
 * other and both arrive.
 *
 * Spec: specs/factory.md §4.
 */

import { mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, renameSync, openSync, writeSync, fsyncSync, closeSync, rmdirSync, statSync, copyFileSync, realpathSync } from 'fs';
import { join, basename, resolve, sep } from 'path';
import { spawn } from 'child_process';
import { randomBytes, timingSafeEqual } from 'crypto';
import { fileURLToPath } from 'url';
import * as Engine from './factory-engine.js';
import * as Git from './factory-git.js';
import { validateFactory, normalizeFactory, normalizeLimits, usageOver, usageResumable, windowTimePct, MANAGER_ID, flowGraph, reachable, branchTree, departmentOf, managerNodeOf, ownManagerNode, rosterOfNode, shownFactory, shownName } from './factory-model.js';
import { reduce, replay, asksOf, timeLeft, isHeld, UNFINISHED as UNFINISHED_SET, JOURNAL_VERSION } from './factory-journal.js';
import { runView, listView } from './factory-view.js';
import { systemPromptFor, stepMessage, nudgeMessage, cancelMessage, recoveryOverview } from './factory-prompts.js';
import { hardDeny, ruleMatches, checkRule, ruleForRequest, describeRequest, batchMessage, denyMessage, DENY_RULES, ALLOW_RULES, GATEKEEPER_ID, gatekeeperPrompt, startRules, scopedRules, rulesFor } from './factory-permissions.js';
import { missingSkills } from './factory-skills.js';
import { checkCr, crMarkdown, crBrief, crText, normalizeTemplate } from './factory-cr.js';
import { requestContext } from './factory-triggers.js';
import { createSecretVault, decide as decideSecret } from './factory-secrets.js';
import { chatToken } from './chat-token.js';
import { baseAlias } from './project-store.js';

/** Runs in these states hold their project: no second run can start. */
export const UNFINISHED = UNFINISHED_SET;

const SETTLE_MS = 20_000;
const DIRECTOR_GRACE_MS = 2 * 60_000;   // how long a Director mid-turn may still speak after its result was merged
const SETUP_TIMEOUT_MS = 15 * 60 * 1000;
const SETUP_OUTPUT_MAX = 4000;
const PERMISSION_BATCH_MS = 1500;   // parallel branches asking at once arrive as one message
const AUTO_RECOVER_DELAYS = [30_000, 2 * 60_000, 10 * 60_000];
// The waiting item of a request of the Director's own (in its chat): 'own:<requestId>'.
const OWN_PREFIX = 'own:';
const WOKE_GRACE_MS = 3000;   // a turn starting this soon after a send was started by it
const SECRET_ASK_MS = 10 * 60 * 1000;

/**
 * @param {object} o
 * @param {string} o.dataDir
 * @param {object} o.agents         see claudeUiAgents() for the shape
 * @param {(alias:string) => {path:string}|null} o.getProject
 * @param {(id:string) => {factory, validation}|null} o.getFactory
 * @param {(project:string) => Array<{name:string, description:string}>} [o.listSkills]  skills a project can see
 * @param {object} [o.git]          factory-git.js (tests may wrap it)
 * @param {{ under:(root:string)=>string[], remove:(key:string)=>any }} [o.services]  preview services a run started, by folder
 * @param {(kind:string, run:object, text:string) => void} [o.notify]
 * @param {(run:object) => void} [o.onChange]
 * @param {(id:string, pin:string) => Promise<{ok:boolean, name?:string, needsUpgrade?:boolean, error?:string}>} [o.unlockSecret]
 *        checks a secret's PIN (secrets-store.decryptSecret); the value it
 *        returns is dropped at once
 * @param {(id:string) => {id:string, name:string}|null} [o.secretMeta]  a secret's name
 * @param {object} [o.workersApi]   worker PCs (workers-protocol.md, phase 5); absent: no PCs,
 *        everyone runs on this server. { resolve(nameOrId) -> {id, name, online}|null,
 *        isOnline(id) -> bool, onChange(cb(workerId, online)) -> unsubscribe,
 *        pullChat(chatId, { base, intoWorktree, branch }) -> Promise<{ ok, head?, error? }>,
 *        chatEnd?(chatId) -> { reason, started }|null (why a chat on a PC ended, when it said) }
 */
export function createFactoryRunner({
  dataDir, agents, getProject, getFactory, git = Git, listSkills = () => [], services = null,
  notify = () => {}, onChange = () => {},
  unlockSecret = null, secretMeta = () => null,
  workersApi = null,
  secretAskMs = SECRET_ASK_MS,   // how long a secret request waits on the Director or the Gatekeeper
  settleMs = SETTLE_MS, setupTimeoutMs = SETUP_TIMEOUT_MS, permissionBatchMs = PERMISSION_BATCH_MS,
  autoRecoverDelays = AUTO_RECOVER_DELAYS,
  onCommit = null,   // (runId, event, record) after each journaled event: tests compare the live run with a replay
  tickScale = 1,   // tests shrink the ticker's minutes
  minuteMs = 60_000,   // tests shrink workerOfflineMinutes' minutes
  wokeGraceMs = WOKE_GRACE_MS,   // tests shorten it
  now = () => new Date().toISOString(),
}) {
  const RUNS = join(dataDir, 'factory-runs');
  /** runId -> entry */
  const runs = new Map();
  /** chatId -> { runId, employeeId } */
  const chats = new Map();
  /** Projects claimed by a run that is still being set up (before its first event). */
  const claiming = new Set();
  /**
   * The secrets each run's person unlocked (factory-secrets.js): in memory
   * only, never in the journal or the cache, so a restart starts it empty.
   */
  const vault = createSecretVault();

  if (typeof agents.onPermission === 'function') agents.onPermission((req) => onPermissionRequest(req));
  // D4: a Director chat's waitingOn reads what its run waits on the person for.
  if (typeof agents.setFactoryWaits === 'function') agents.setFactoryWaits((chatId) => waitsForChat(chatId));
  // A request of the Director's own comes or goes: the run's view (its line, waiting) changes with it.
  if (typeof agents.onPendingChange === 'function') {
    agents.onPendingChange((chatId) => {
      const info = chatInfo(chatId);
      const entry = info && info.employeeId === MANAGER_ID && runs.get(info.runId);
      if (entry) { try { onChange(summary(entry)); } catch { /* a listener's problem */ } }
    });
  }

  /** A worker PC going away or coming back holds or resumes the steps on it. */
  let unsubscribeWorkers = null;
  if (workersApi && typeof workersApi.onChange === 'function') {
    try {
      unsubscribeWorkers = workersApi.onChange((workerId, online) => {
        onWorkerChange(String(workerId || ''), !!online).catch(() => { /* best effort */ });
      });
    } catch { unsubscribeWorkers = null; }
  }

  /**
   * Everything the runner says into a chat goes through here, so a turn that
   * starts with no message behind it (a background command finishing wakes
   * the CLI on its own) can be told apart from one it started. chatId -> ms.
   */
  const lastSent = new Map();
  // opts.synthetic: relayed text that is not the task itself (a manager's
  // steering, a trigger firing again): marked so for Claude Code, see
  // claude-ui.js sendMessage.
  function sendTo(chatId, text, opts = null) {
    lastSent.set(chatId, Date.now());
    return opts ? agents.send(chatId, text, opts) : agents.send(chatId, text);
  }

  // ─── Journal and cache ───

  const runDir = (id) => join(RUNS, id);
  const journalFile = (id) => join(runDir(id), 'events.jsonl');
  const cacheFile = (id) => join(runDir(id), 'run.json');

  function newEntry(rec) {
    return {
      rec,
      live: { employees: {}, permissions: [], managerIdle: false, error: '', seats: [] },
      lock: Promise.resolve(), timers: {}, watchers: {}, waits: {}, draining: false, skills: null, autoTries: 0,
    };
  }

  const st = (entry) => entry.rec.state;
  const rr = (entry) => entry.rec.run;

  // ─── The run's short id ───
  // "r7": the run's place among its factory's runs, oldest first. Runs are
  // never deleted, so it never changes; it is the one short id every client
  // shows (crumbs, chat header, card line, lists, bench), worked out here
  // and nowhere else. A run from a factory without an id counts under the
  // factory's name.
  const factoryKeyOf = (entry) => rr(entry).factoryId || st(entry).snapshot.name || '';
  function numberRuns() {
    const byFactory = new Map();
    const order = [...runs.values()].sort((a, b) => String(st(a).createdAt).localeCompare(String(st(b).createdAt)) || String(st(a).id).localeCompare(String(st(b).id)));
    for (const e of order) { const k = factoryKeyOf(e); const n = (byFactory.get(k) || 0) + 1; byFactory.set(k, n); e.short = 'r' + n; }
  }
  function nextShort(key) {
    let max = 0;
    for (const e of runs.values()) if (factoryKeyOf(e) === key) max = Math.max(max, parseInt(String(e.short || '').slice(1), 10) || 0);
    return 'r' + (max + 1);
  }

  // ─── Managers and departments (docs/factory-branches.md) ───
  // A run's flow never changes shape while it runs, so who manages whom is
  // worked out once per run.
  const treeOf = (entry) => entry.tree || (entry.tree = branchTree(st(entry).snapshot));
  /** The roster id of the manager a person answers to: the nearest one; the Director when there are no departments. */
  function managerOfPerson(entry, employeeId) {
    const f = st(entry).snapshot;
    const tree = treeOf(entry);
    if (!tree.uses || employeeId === MANAGER_ID) return MANAGER_ID;
    const n = f.nodes.find(x => x.id === managerNodeOf(f, tree, employeeId));
    return (n && rosterOfNode(n)) || MANAGER_ID;
  }
  /** The roster ids in a manager's department, nested ones included (everyone, for the Director). */
  function departmentIds(entry, managerId) {
    const f = st(entry).snapshot;
    if (managerId === MANAGER_ID) return new Set(f.roster.filter(x => x.id !== MANAGER_ID).map(x => x.id));
    const own = ownManagerNode(f, managerId);
    return own ? departmentOf(f, treeOf(entry), own) : new Set();
  }
  const isManagerPerson = (entry, employeeId) => employeeId === MANAGER_ID || !!ownManagerNode(st(entry).snapshot, employeeId);

  /** Append an event (flushed to disk), fold it in, refresh the cache. */
  function commit(entry, ev) {
    // halt() (tests): the process is dead from here; nothing more is written.
    if (halted) throw new Error('factory runner halted');
    const e = { ...ev, at: ev.at || now() };
    const id = entry.rec?.state?.id || ev.id;
    mkdirSync(runDir(id), { recursive: true });
    const fd = openSync(journalFile(id), 'a');
    try { writeSync(fd, JSON.stringify(e) + '\n'); fsyncSync(fd); } finally { closeSync(fd); }
    entry.rec = reduce(entry.rec, e);
    stamp(entry, e.at);
    // Stopped, finished, discarded or crashed: its unlocked secrets go.
    // (Paused is still running and keeps them.)
    const status = entry.rec?.state?.status;
    if (status && (!UNFINISHED.has(status) || status === 'crashed')) vault.forgetRun(id);
    writeCache(entry);
    if (onCommit) { try { onCommit(id, e, entry.rec); } catch { /* an observer's problem */ } }
    return entry.rec;
  }

  /**
   * When this server saw each history line and since when each token is
   * where it is: the run view's times (factory-view.js). The engine keeps no
   * clock; these are kept beside it, in the cache, and come from the journal's
   * own times for a run whose cache has none (load).
   */
  function stamp(entry, at) {
    const s = entry.rec && entry.rec.state;
    if (!s) return;
    const T = entry.live.stamps || (entry.live.stamps = { seq: {}, tokens: {}, lastSeq: 0 });
    const ms = Date.parse(at) || Date.now();
    let top = T.lastSeq;
    for (let i = s.history.length - 1; i >= 0 && s.history[i].seq > T.lastSeq; i--) { T.seq[s.history[i].seq] = at; if (s.history[i].seq > top) top = s.history[i].seq; }
    T.lastSeq = top;
    const first = s.history.length ? s.history[0].seq : 0;
    for (const k of Object.keys(T.seq)) if (Number(k) < first) delete T.seq[k];
    const seen = new Set();
    for (const t of s.tokens) {
      const where = t.nodeId + '|' + t.status;
      seen.add(t.id);
      if (!T.tokens[t.id] || T.tokens[t.id].where !== where) T.tokens[t.id] = { where, since: ms };
    }
    for (const k of Object.keys(T.tokens)) if (!seen.has(k)) delete T.tokens[k];
  }

  function writeCache(entry) {
    const id = st(entry).id;
    const tmp = cacheFile(id) + '.tmp';
    writeFileSync(tmp, JSON.stringify({ rec: entry.rec, error: entry.live.error || '', ...(entry.live.stamps ? { stamps: entry.live.stamps } : {}) }), { mode: 0o600 });
    renameSync(tmp, cacheFile(id));
    try { onChange(summary(entry)); } catch { /* a listener's problem */ }
  }

  /** The journal's events; a damaged line ends it (a crash mid-append). */
  function readJournal(id) {
    const f = journalFile(id);
    if (!existsSync(f)) return [];
    const out = [];
    for (const line of readFileSync(f, 'utf-8').split('\n')) {
      if (!line.trim()) continue;
      try { out.push(JSON.parse(line)); } catch { break; }
    }
    return out;
  }

  /**
   * For tests: the process dying at this instant. Nothing more is journaled
   * (whatever was in flight ends at its next write); a new runner on the same
   * data folder then finds the run exactly as a crash would have left it.
   */
  let halted = false;
  function halt() { halted = true; dispose(); }

  /** At boot: every run, from its cache if whole and current, else by replay. */
  function load() {
    if (!existsSync(RUNS)) return;
    const loaded = [];
    for (const name of readdirSync(RUNS)) {
      const events = readJournal(name);
      if (!events.length) continue;
      let rec = null, stamps = null;
      try {
        const cached = JSON.parse(readFileSync(cacheFile(name), 'utf-8'));
        if (cached?.rec?.v === JOURNAL_VERSION && cached.rec.events === events.length) { rec = cached.rec; stamps = cached.stamps && typeof cached.stamps === 'object' ? cached.stamps : null; }
      } catch { rec = null; }
      let rebuilt = false;
      if (!rec) {
        // Rebuilt from the journal, event by event, so the view's times come back with it (each event's own time).
        const tmp = { rec: null, live: {} };
        for (const ev of events) { tmp.rec = reduce(tmp.rec, ev); stamp(tmp, ev.at); }
        rec = tmp.rec; stamps = tmp.live.stamps || null; rebuilt = true;
      }
      if (!rec?.state?.id) continue;
      if (!stamps) {
        // Cached by a server that kept no times: they come from the journal once, or the run's next move would date
        // every line before it.
        const tmp = { rec: null, live: {} };
        try { for (const ev of events) { tmp.rec = reduce(tmp.rec, ev); stamp(tmp, ev.at); } stamps = tmp.live.stamps || null; rebuilt = true; } catch { stamps = null; }
      }
      const entry = newEntry(rec);
      entry.rebuilt = rebuilt;
      entry.diedAt = events[events.length - 1].at;
      if (stamps && stamps.seq && stamps.tokens) entry.live.stamps = stamps;
      runs.set(rec.state.id, entry);
      loaded.push(entry);
    }
    // Every run is in before any is numbered or written, so each summary has its short id.
    numberRuns();
    for (const entry of loaded) {
      const rec = entry.rec;
      if (entry.rebuilt) writeCache(entry);
      if (UNFINISHED.has(rec.state.status) && rec.state.status !== 'crashed') {
        commit(entry, { type: 'crash', reason: 'Crundi restarted, and every chat of the run ended with it', diedAt: entry.diedAt });
      }
      delete entry.diedAt;
      if (st(entry).status === 'crashed') scheduleAutoRecover(entry);
    }
  }

  /** Serialise everything that touches one run. */
  function locked(entry, fn) {
    const p = entry.lock.then(fn, fn);
    entry.lock = p.catch(() => {});
    return p;
  }

  // ─── Reads ───

  function summary(entry) {
    const s = st(entry), r = rr(entry), L = entry.live;
    // Names and labels as shown: a run from before the rename (its journal
    // folds with the words of then) still reads "Director" to the person.
    const shown = shownFactory(s.snapshot);
    const nodes = new Map(shown.nodes.map(n => [n.id, n]));
    const roster = new Map(shown.roster.map(x => [x.id, x]));
    // A run that is over holds nothing open: nobody is out, nothing is held and
    // no question waits (UAT F62, F206). A crashed one asks nothing until it is recovered.
    const over = !UNFINISHED.has(s.status);
    const asks = over || s.status === 'crashed' ? [] : asksOf(entry.rec);
    return {
      id: s.id,
      short: entry.short || '',
      project: s.project,
      factoryId: r.factoryId,
      factoryName: s.snapshot.name,
      factoryVersion: r.factoryVersion,
      task: s.task,
      trigger: r.trigger || null,
      cr: r.cr ? {
        title: r.cr.title,
        sections: s.snapshot.settings.crTemplate.filter(x => r.cr.sections[x.id]).map(x => ({ id: x.id, label: x.label, text: r.cr.sections[x.id] })),
        attachments: r.cr.attachments.map(a => ({ name: a.name })), file: r.cr.file,
      } : null,
      status: s.status,
      waitingOn: over ? '' : r.paused ? (r.paused.by === 'usage' ? 'usage' : 'paused') : r.capHit ? 'cap' : asks.length ? 'ask' : L.managerIdle ? 'manager' : '',
      paused: (!over && r.paused) || null,
      capHit: (!over && r.capHit) || null,
      crash: s.status === 'crashed' ? r.crash : null,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
      handoffs: s.handoffs,
      worktree: r.worktree,
      // Is there still a worktree to read the diff from? A merge, Keep and Discard remove it (UAT F199).
      canDiff: !!r.worktree && existsSync(r.worktree),
      root: r.root,
      repo: r.repo,
      branch: r.branch,
      parentBranch: r.parentBranch,
      baseCommit: r.baseCommit || '',
      policy: r.policy || '',
      dirtyAtStart: !!r.dirty,
      managerChatId: L.employees[MANAGER_ID]?.chatId || '',
      // Managers and their branches as they stand (capability 'factory-branches'):
      // [{ nodeId, rosterId, status, unread, list: [{ id, name, out, round }] }]; [] without branches.
      branches: Engine.branchesIn(s).map(b => ({ nodeId: b.nodeId, rosterId: b.rosterId, name: roster.get(b.rosterId)?.name || b.rosterId, status: b.status, unread: b.unread, list: b.list.map(x => ({ id: x.id, name: x.name, out: x.out && !over, round: x.round, ...(x.stopped || (over && x.out) ? { stopped: true } : {}), ...(x.escalated ? { escalated: true } : {}) })) })),
      // How often each connection was taken: { edgeId: count }, only those that were (the canvas's used lines).
      edgeCounts: { ...(s.edgeCounts || {}) },
      tokens: s.tokens.map(t => {
        const n = nodes.get(t.nodeId);
        const who = Engine.personOf(s, t);
        const wp = t.status === 'wait' ? (r.waits || {})[t.id] : null;
        const wl = wp ? entry.waits[t.id] : null;
        return {
          id: t.id, nodeId: t.nodeId, label: t.delegate ? 'Job from the Director' : n?.label || n?.type || '', status: t.status, employeeId: who || '', employee: roster.get(who)?.name || '', ws: t.ws,
          ...(t.delegate ? { job: t.delegate.task } : {}),
          ...(t.branch ? { branch: { home: t.branch.home, id: t.branch.id, round: t.branch.round } } : {}),
          ...(who && (t.status === 'work' || t.status === 'answer') && L.permissions.some(p => p.employeeId === who) ? { blocked: true } : {}),
          ...(who && L.employees[who]?.workerHeld && L.employees[who].busy === t.id ? { waitingForPc: L.employees[who].workerHeld.name } : {}),
          ...(wp ? { wait: { kind: wp.kind, what: n?.wait?.what || '', startedAt: wp.startedAt, deadline: wp.deadline, timeoutAt: wp.timeoutAt, tries: wl?.tries || 0, last: (wl?.last || '').slice(-300), ...(wp.key ? { signalPath: `/api/factory-hook/wait/${s.id}/${t.id}?key=${wp.key}` } : {}) } } : {}),
        };
      }),
      employees: Object.fromEntries(shown.roster.map(x => {
        const e = L.employees[x.id] || {};
        let activity = null;
        if (e.chatId && agents.activity) { try { activity = agents.activity(e.chatId); } catch { activity = null; } }
        return [x.id, { chatId: e.chatId || '', busy: e.busy || null, queued: (e.queue || []).length, retired: !!r.retired[x.id], name: x.name, ...(e.held || e.workerHeld ? { held: true } : {}), ...(e.workerHeld ? { waitingForPc: e.workerHeld.name } : {}), ...(e.chatId && e.pc ? { pc: e.pc.name } : {}), ...(activity ? { activity } : {}) }];
      })),
      liveSessions: Object.values(L.employees).filter(e => e.chatId).length,
      // Who runs on a worker PC, and whether that PC is online now.
      onPcs: onPcsOf(entry),
      // PCs this run waits for: since when, and whether past workerOfflineMinutes ("Move to this server").
      pcsAway: pcsAwayOf(entry),
      usage: usageOf(r),
      limits: limitsOf(entry),
      // The run's loops and caps as they stand (capability 'factory-run-limits':
      // POST action 'runLimits' changes them for this run).
      loops: loopsView(entry),
      caps: capsView(entry),
      waitingForSeat: entry.live.seats.map(x => ({ tokenId: x.ef.tokenId, employeeId: x.ef.employeeId, employee: s.snapshot.roster.find(p => p.id === x.ef.employeeId)?.name || x.ef.employeeId })),
      findings: Engine.ledgerOf(s).items.map(i => ({ id: i.id, text: i.text, where: i.where, blocking: i.blocking, status: i.status, by: shownName(roster.get(i.by)) || i.by, reopened: i.reopened || 0 })),
      asks,
      managerMode: r.managerMode,
      teamMode: r.teamMode || 'ask',
      gatekeeper: !!s.snapshot.settings.gatekeeper?.enabled,
      // The factory's secrets: names, and whether each is unlocked for this
      // run right now (the PINs stay in memory and are never shown).
      secrets: (s.snapshot.settings.secrets || []).map(id => ({ id, name: secretMeta(id)?.name || '', unlocked: vault.has(s.id, id) })),
      permissions: L.permissions.map(p => ({ id: p.id, employee: p.employee, toolName: p.toolName, input: p.input, at: p.at, sent: p.sent, ...(p.kind ? { kind: p.kind } : {}) })),
      rules: scopedRules(r.rules),
      outcome: s.outcome,
      // The result card's entry in the Director's chat, once the run finished (a client scrolls to it).
      ...(r.result && r.result.card ? { resultEntry: r.result.card } : {}),
      setup: r.setup,
      missingSkills: r.missingSkills,
      timeLeftMs: Math.max(0, timeLeft(entry.rec, Date.now())),
      autoRecover: !!s.snapshot.settings.autoRecover,
      error: L.error || '',
      // The run view's model (capability 'factory-run-view', factory-view.js).
      view: viewOf(entry),
    };
  }

  /** factory-view.js's inputs from this run's state and what the runner saw. */
  function viewOf(entry) {
    const s = st(entry), r = rr(entry), L = entry.live;
    try {
      const T = L.stamps || { seq: {}, tokens: {} };
      const caps = capsView(entry);
      const unlockedAtStart = (r.secrets && r.secrets.unlockedAtStart) || [];
      return runView({ ...s, snapshot: shownFactory(s.snapshot) }, {
        now: Date.now(),
        short: entry.short || '',
        // The run's own status: the journal says 'paused' while it is held, and a crash, a
        // stop or the end wins over a pause it was in (UAT WC-15, F206).
        status: s.status,
        resting: restingTokens(entry),
        time: { activeMs: r.time ? r.time.activeMs : 0, since: (r.time && r.time.since) || '', maxMinutes: caps.maxMinutes },
        maxHandoffs: caps.maxHandoffs,
        costUsd: usageOf(r).costUsd,
        chats: Object.fromEntries(Object.entries(L.employees).filter(([, e]) => e.chatId).map(([id, e]) => [id, e.chatId])),
        tokenSince: Object.fromEntries(Object.entries(T.tokens).map(([id, x]) => [id, x.since])),
        seqAt: T.seq,
        permissions: L.permissions.map(p => ({ ...p, decider: p.decider || managerOfPerson(entry, p.employeeId) })),
        ownPermissions: UNFINISHED.has(s.status) ? ownPermissions(entry) : [],
        gatekeeper: gatekeeperOn(entry),
        capHit: r.capHit || null,
        crash: s.status === 'crashed' ? r.crash : null,
        pcsAway: pcsAwayOf(entry).map(a => ({ name: a.worker, employees: a.employees, overdue: a.overdue })),
        parentBranch: r.parentBranch || '',
        secretsLocked: UNFINISHED.has(s.status) && s.status !== 'crashed' ? unlockedAtStart.filter(x => !vault.has(s.id, x.id)).map(x => x.name || x.id) : [],
      });
    } catch (err) {
      // A view that cannot be worked out never takes the run's summary with it.
      return null;
    }
  }

  /**
   * The steps whose person is not in a turn: the Director talking with the
   * person, a step queued behind its person's other one or waiting for a
   * seat, someone told to wait, or whose PC is away. Their dots are still.
   */
  function restingTokens(entry) {
    const L = entry.live, ids = new Set(L.seats.map(x => x.ef.tokenId));
    for (const [eid, emp] of Object.entries(L.employees)) {
      for (const q of emp.queue || []) ids.add(q.tokenId);
      if (emp.busy && (emp.held || emp.workerHeld || (eid === MANAGER_ID && L.managerIdle))) ids.add(emp.busy);
    }
    return [...ids];
  }

  function listRuns({ project } = {}) {
    const key = project ? String(project).toLowerCase() : '';
    return [...runs.values()].filter(e => !key || st(e).project === key).map(e => { const { edgeCounts, ...x } = summary(e); return x.view ? { ...x, view: listView(x.view) } : x; })
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  }

  /**
   * For GET /api/kanban: cardId → the summary of the newest run that card
   * started. The runs are picked first; only those have their view worked out.
   */
  function cardRuns({ project } = {}) {
    const key = project ? String(project).toLowerCase() : '';
    const newest = new Map();
    for (const e of runs.values()) {
      const r = rr(e), s = st(e);
      const card = r.trigger && r.trigger.cardId;
      if (!card || (key && s.project !== key)) continue;
      const had = newest.get(card);
      if (!had || String(s.createdAt).localeCompare(String(st(had).createdAt)) > 0) newest.set(card, e);
    }
    return new Map([...newest].map(([card, e]) => [card, summary(e)]));
  }

  function getRun(id) {
    const e = runs.get(id);
    if (!e) return null;
    // Each line with when it was made (optional `at`): a client dates the last 200 without the journal's start.
    const seqAt = (e.live.stamps && e.live.stamps.seq) || {};
    return { ...summary(e), history: st(e).history.slice(-200).map(h => (seqAt[h.seq] ? { ...h, at: seqAt[h.seq] } : h)), snapshot: shownFactory(st(e).snapshot), permissionLog: rr(e).perms.log.slice(-200) };
  }

  function activeRunFor(project) {
    const key = String(project || '').toLowerCase();
    for (const e of runs.values()) if (st(e).project === key && UNFINISHED.has(st(e).status)) return summary(e);
    return null;
  }

  /** Which run and person a chat belongs to, if any. */
  function chatInfo(chatId) { return chats.get(String(chatId || '')) || null; }

  /**
   * The run a chat belongs to even when the chat is not open: a step that is
   * parked, or waits for its PC, still has its chat id on the run's record
   * and is started again under it. Live chats first, then each run's
   * recorded sessions. (The storage report of a PC asks this: a folder there
   * is in use while the run that holds it is alive.)
   */
  function runOfChat(chatId) {
    const id = String(chatId || '');
    if (!id) return null;
    const live = chats.get(id);
    if (live) return { runId: live.runId, employeeId: live.employeeId };
    for (const [runId, e] of runs) {
      for (const [employeeId, s] of Object.entries(rr(e).sessions || {})) if (s && s.chatId === id) return { runId, employeeId };
    }
    return null;
  }

  /** name -> description of the skills a project can see (cached per run). */
  function skillsOf(entry) {
    if (!entry.skills) {
      let list = [];
      try { list = listSkills(st(entry).project) || []; } catch { list = []; }
      entry.skills = new Map(list.map(x => [x.name, x.description || '']));
    }
    return entry.skills;
  }

  /** Commit options for a run: its linked skills are never committed. */
  const excl = (entry) => ({ exclude: rr(entry).skillExcludes || [] });

  // ─── Start ───

  /**
   * files: [{ name, content }] written into the change request's folder and
   * listed with its attachments (a trigger's copy of the call that started it).
   */
  async function startRun({ project, factoryId, task, cr, files = [], mergeMode, ignoreMissingSkills = false, trigger = null, secretPins = null } = {}) {
    // Factories are the project's: a run asked for in a worktree runs in its project (next-4.md A).
    const key = baseAlias(project);
    const proj = getProject(key);
    if (!proj) return { ok: false, error: `Project "${project}" not found.` };
    const existing = activeRunFor(key);
    if (existing || claiming.has(key)) {
      return { ok: false, busy: true, runId: existing?.id || '', error: existing ? `A factory is already ${existing.status === 'crashed' ? 'waiting to be recovered' : 'running'} in this project ("${existing.factoryName}"). Finish or stop it first.` : 'A factory is being started in this project.' };
    }
    const got = getFactory(factoryId);
    if (!got) return { ok: false, error: 'Factory not found.' };
    // A change request (the start form), or a plain task (older callers).
    let crIn = null;
    if (cr) {
      const c = checkCr(cr, normalizeFactory(got.factory).settings.crTemplate, { lenient: !!trigger });
      if (!c.ok) return { ok: false, field: c.field, error: c.error };
      crIn = c.cr;
      // Attachments come from the project's upload folder (the chat's paperclip), nowhere else.
      const upDir = join(proj.path, 'crundi_attachments');
      for (const a of crIn.attachments) {
        let real = '';
        try { real = realpathSync(a.path); } catch { return { ok: false, field: 'attachments', error: `The attachment "${a.name}" is gone; attach it again.` }; }
        let base = upDir; try { base = realpathSync(upDir); } catch { /* none yet */ }
        if (!real.startsWith(base + sep)) return { ok: false, field: 'attachments', error: `"${a.name}" is not an uploaded attachment.` };
        a.path = real;
      }
    }
    const taskText = crIn ? crIn.title : String(task || '').trim();
    if (!taskText) return { ok: false, error: 'Give the factory a task.' };
    const v = validateFactory(got.factory);
    if (!v.ok) return { ok: false, invalid: true, errors: v.errors, error: `This factory cannot run yet: ${v.errors.length} problem${v.errors.length === 1 ? '' : 's'} to fix in the editor.` };
    let known = [];
    try { known = listSkills(key) || []; } catch { known = []; }
    const factory = normalizeFactory(got.factory);
    const missing = missingSkills(factory, crIn ? crText(crIn) : taskText, new Set(known.map(x => x.name)));
    if (missing.length && !ignoreMissingSkills) {
      return { ok: false, missingSkills: missing, error: `This factory names skill${missing.length === 1 ? '' : 's'} this project does not have: ${missing.map(n => '/' + n).join(', ')}. Install ${missing.length === 1 ? 'it' : 'them'}, or start anyway.` };
    }

    // The PINs the person typed for the factory's secrets, checked before
    // anything is made: a wrong one is said now, while they are there.
    const unlocked = [];
    if (secretPins && typeof secretPins === 'object' && unlockSecret) {
      for (const sid of factory.settings.secrets || []) {
        const pin = secretPins[sid];
        if (pin == null || pin === '') continue;
        const r = await unlockSecret(sid, String(pin));
        if (!r || !r.ok) {
          const name = r?.name || secretMeta(sid)?.name || sid;
          return { ok: false, field: 'secrets', secretId: sid, error: r?.error === 'Secret not found' ? `The secret "${name}" no longer exists; remove it from the factory.` : `The PIN or passphrase for "${name}" is not right.` };
        }
        unlocked.push({ id: sid, name: r.name || secretMeta(sid)?.name || sid, pin: String(pin), needsUpgrade: !!r.needsUpgrade });
      }
    }

    claiming.add(key);
    try {
      const id = 'run_' + Date.now().toString(36) + randomBytes(3).toString('hex');
      const wt = await git.createRunWorktree({ repo: proj.path, project: key, runId: id, name: factory.name });
      if (!wt.ok) return { ok: false, error: wt.error };
      const skillExcludes = git.linkProjectSkills ? git.linkProjectSkills(wt.repo, wt.path) : [];
      mkdirSync(join(runDir(id), 'shared'), { recursive: true });
      mkdirSync(join(runDir(id), 'notes'), { recursive: true });
      // The change request goes in the shared folder, with copies of its
      // attachments, where every member of the team can read it.
      let crRec = null;
      if (crIn) {
        const dir = join(runDir(id), 'shared', 'change-request');
        mkdirSync(dir, { recursive: true });
        const attachments = crIn.attachments.map((a, i) => {
          const name = (i + 1) + '-' + basename(a.name).replace(/[^\w.\-]+/g, '_').slice(-80);
          copyFileSync(a.path, join(dir, name));
          return { name: a.name, path: join(dir, name) };
        });
        for (const f of (Array.isArray(files) ? files : []).slice(0, 5)) {
          const name = basename(String(f.name || 'file.txt')).replace(/[^\w.\-]+/g, '_').slice(-80) || 'file.txt';
          writeFileSync(join(dir, name), String(f.content ?? '').slice(0, 2_000_000));
          attachments.push({ name, path: join(dir, name) });
        }
        crRec = { ...crIn, attachments, file: join(runDir(id), 'shared', 'CHANGE-REQUEST.md') };
        writeFileSync(crRec.file, crMarkdown(crRec, factory.settings.crTemplate));
      }

      const entry = newEntry(null);
      entry.short = nextShort(factoryId || factory.name || '');
      commit(entry, {
        type: 'start', v: JOURNAL_VERSION, id, project: key, factory, task: taskText, cr: crRec, trigger: trigger || null, factoryId, factoryVersion: got.factory.version,
        mergeMode: mergeMode === 'auto' || mergeMode === 'ask' ? mergeMode : '',
        wt: { repo: wt.repo, root: wt.root, path: wt.path, branch: wt.branch, parentBranch: wt.parentBranch, baseCommit: wt.baseCommit, dirty: wt.dirty },
        skillExcludes, missingSkills: missing,
        rules: startRules(factory.settings, wt.repo, factory.roster),
      });
      runs.set(id, entry);
      claiming.delete(key);
      if (unlocked.length) {
        for (const u of unlocked) vault.remember(id, u.id, u.pin);
        // Which were unlocked, by name: never the PINs.
        commit(entry, { type: 'secrets-unlocked', secrets: unlocked.map(u => ({ id: u.id, name: u.name })) });
      }

      const setupCmd = factory.settings.setupCommand.trim();
      if (setupCmd) {
        const res = await runSetup(setupCmd, wt.path);
        commit(entry, { type: 'setup', status: res.ok ? 'ok' : 'failed', code: res.code, command: setupCmd, output: res.output });
      }

      // The Director's chat exists from the start: it is where the person watches.
      const mgr = await ensureSession(entry, MANAGER_ID);
      if (!mgr.ok) {
        entry.live.error = `Could not start the Director: ${mgr.error}`;
        commit(entry, { type: 'stop' });
        return { ok: false, error: entry.live.error };
      }
      // A run starting while usage is already high must not wait a minute
      // for the one-at-a-time rule: read it now (briefly; best effort).
      if (usageSource) {
        try { const u = await Promise.race([usageSource(), new Promise(res => setTimeout(() => res(null), 3000))]); if (u && u.ok !== false) usageNow = u; } catch { /* keep the last reading */ }
      }
      await locked(entry, async () => {
        commit(entry, { type: 'begin' });
        startClock(entry);
        await drain(entry);
      });
      notify('started', summary(entry), `Factory "${factory.name}" started in ${key}.`);
      // upgradable: secrets unlocked with an old lock, for the client's "set a passphrase" prompt.
      const upgradable = unlocked.filter(u => u.needsUpgrade).map(u => u.id);
      return { ok: true, run: summary(entry), ...(upgradable.length ? { upgradable } : {}) };
    } finally {
      claiming.delete(key);
    }
  }

  function runSetup(command, cwd) {
    return new Promise((done) => {
      let out = '';
      let child;
      try { child = spawn('bash', ['-lc', command], { cwd, env: process.env }); }
      catch (err) { return done({ ok: false, code: -1, output: err.message }); }
      const keep = (b) => { out = (out + b.toString()).slice(-SETUP_OUTPUT_MAX); };
      child.stdout.on('data', keep);
      child.stderr.on('data', keep);
      const t = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* gone */ } }, setupTimeoutMs);
      child.on('error', (err) => { clearTimeout(t); done({ ok: false, code: -1, output: err.message }); });
      child.on('close', (code) => { clearTimeout(t); done({ ok: code === 0, code, output: out.trim() }); });
    });
  }

  // ─── Sessions ───

  function paths(entry, employeeId) {
    const dir = runDir(st(entry).id);
    return {
      worktree: rr(entry).worktree,
      branch: rr(entry).branch,
      parentBranch: rr(entry).parentBranch,
      notesFile: join(dir, 'notes', `${employeeId}.md`),
      sharedDir: join(dir, 'shared'),
    };
  }

  function empOf(entry, employeeId) {
    const L = entry.live.employees;
    if (!L[employeeId]) L[employeeId] = { chatId: '', busy: null, queue: [], nudged: false };
    return L[employeeId];
  }

  /** The Gatekeeper is not on the roster: it is a setting of the factory. */
  function gatekeeperEntry(f) {
    return { id: GATEKEEPER_ID, name: 'Gatekeeper', persona: '', model: f.settings.gatekeeper?.model || 'haiku', effort: '', memory: 'keep',
      tools: { allow: [], deny: ['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Bash'] }, skills: [] };
  }

  // ─── Steps on a worker PC (workers-protocol.md, phase 5) ───

  const pcOnline = (id) => { try { return !!workersApi.isOnline(id); } catch { return false; } };
  /**
   * Why a chat on a PC ended, when the PC gave a reason: { reason, started },
   * or null (not on a PC, or no reason given). The reason is its first line
   * (a refusal carries the tail of the PC's log after it), cut to fit a sentence.
   */
  function pcEnd(where, chatId) {
    if (!where || !workersApi || typeof workersApi.chatEnd !== 'function') return null;
    let e = null;
    try { e = workersApi.chatEnd(chatId); } catch { e = null; }
    const line = String((e && e.reason) || '').split('\n').map(l => l.trim()).find(Boolean) || '';
    if (!line) return null;
    return { reason: line.length > 500 ? `${line.slice(0, 500)}…` : line, started: !!e.started };
  }
  const pcName = (id) => { let w = null; try { w = workersApi?.resolve(id); } catch { w = null; } return w?.name || id; };
  const nameOf = (entry, employeeId) => shownName(st(entry).snapshot.roster.find(r => r.id === employeeId)) || employeeId;

  /**
   * Where a person's step runs: the step node's runsOn, else the person's.
   * null: this server (no PCs, or nothing set). { unknown, want }: a PC this
   * server does not know (it runs here instead). Else { id, name, online }.
   */
  function pcFor(entry, employeeId, nodeId = '') {
    if (!workersApi || employeeId === GATEKEEPER_ID) return null;
    // Moved to this server after its PC stayed away: here for the rest of the run.
    if ((entry.live.moved && entry.live.moved.has(employeeId))
      || st(entry).history.some(h => h.type === 'worker-moved' && (h.employees || []).includes(nameOf(entry, employeeId)))) return null;
    const f = st(entry).snapshot;
    const node = nodeId ? f.nodes.find(n => n.id === nodeId) : employeeId === MANAGER_ID ? f.nodes.find(n => n.type === 'manager' && !n.employeeId) : null;
    // The node's own setting counts only on that person's own step (a job
    // the Director hands out sits on the Director's node).
    const own = node && ((node.type === 'employee' && node.employeeId === employeeId) || (node.type === 'manager' && rosterOfNode(node) === employeeId)) ? node.runsOn : '';
    const want = String(own || f.roster.find(x => x.id === employeeId)?.runsOn || '').trim();
    if (!want) return null;
    let w = null;
    try { w = workersApi.resolve(want); } catch { w = null; }
    if (!w || !w.id) return { unknown: true, want };
    return { id: String(w.id), name: w.name || want, online: pcOnline(String(w.id)) };
  }

  /** Who runs on a PC (by person, and steps that name their own), for the summary and factory_status. */
  function onPcsOf(entry) {
    if (!workersApi) return [];
    const f = st(entry).snapshot, out = [], seen = new Set();
    const add = (employeeId, pc, step = '') => {
      if (!pc || pc.unknown) return;
      const k = `${employeeId}|${pc.id}|${step}`;
      if (seen.has(k)) return;
      seen.add(k);
      const e = entry.live.employees[employeeId];
      out.push({ employee: nameOf(entry, employeeId), employeeId, worker: pc.name, workerId: pc.id, online: pc.online, ...(step ? { step } : {}), ...(e?.workerHeld?.worker === pc.id ? { held: true } : {}) });
    };
    for (const r of f.roster) {
      const e = entry.live.employees[r.id];
      if (e?.chatId && e.pc) add(r.id, { ...e.pc, online: pcOnline(e.pc.id) });
      add(r.id, pcFor(entry, r.id));
    }
    for (const n of f.nodes) if (n.type === 'employee' && n.runsOn) add(n.employeeId, pcFor(entry, n.employeeId, n.id), n.label || n.employeeId);
    return out;
  }

  /** The commit a folder is at ('' if it cannot be read). */
  async function headOf(path) {
    try { const h = await git.git(['rev-parse', 'HEAD'], path); return h.ok ? h.stdout.trim() : ''; } catch { return ''; }
  }

  /**
   * Bring a PC chat's work into the server's worktree for a workspace: the
   * PC's branch fetched onto the workspace's branch, its uncommitted work
   * applied. The caller commits it. `emp.pcTree` is what this chat's folder
   * held when its work was last brought back and committed here: only what
   * changed there since comes over it (a step's work stays uncommitted on the
   * PC after its handoff, and must not come back a second time).
   */
  async function bringBack(entry, chatId, wsId, base, emp = null) {
    const w = rr(entry).ws[wsId] || rr(entry).ws.main || {};
    const intoWorktree = w.path || rr(entry).worktree;
    const branch = w.branch || rr(entry).branch;
    try {
      const brought = emp && emp.pcTree && emp.pcTree.chat === chatId ? emp.pcTree.tree : '';
      const r = await workersApi.pullChat(chatId, { base: base || rr(entry).baseCommit || '', intoWorktree, branch, ...(brought ? { brought } : {}) });
      return r && r.ok ? r : { ok: false, error: (r && r.error) || 'the PC did not answer' };
    } catch (err) {
      return { ok: false, error: err?.message || String(err) };
    }
  }

  /** A PC chat's work is committed here: what its folder holds now need not come again. */
  function broughtBack(emp, chatId, got) {
    if (got && got.tree) emp.pcTree = { chat: chatId, tree: got.tree };
  }

  /** A step whose PC is offline when it should start: it waits, holding no seat. */
  function holdForPc(entry, emp, ef, pc, recovery) {
    emp.busy = ef.tokenId;
    emp.nudged = false;
    emp.workerHeld = { worker: pc.id, name: pc.name, pending: true, ef, recovery, since: now() };
    entry.live.seats = entry.live.seats.filter(x => x.ef.tokenId !== ef.tokenId);
    if (ef.employeeId === MANAGER_ID) pauseForPc(entry, pc);
    armPcAway(entry, pc.id);
    writeCache(entry);
  }

  // ─── A PC away too long (settings.workerOfflineMinutes) ───

  /** How long a PC holding steps may be away before the person is told (0: wait forever). */
  function pcAwayMs(entry) {
    const n = Number(st(entry).snapshot.settings.workerOfflineMinutes);
    return (Number.isFinite(n) && n >= 0 ? n : 30) * minuteMs;
  }
  /** A PC is away holding steps of this run: its clock starts (once). */
  function armPcAway(entry, workerId) {
    if (!workerId) return;
    const A = entry.live.pcAway || (entry.live.pcAway = {});
    if (A[workerId]) return;
    A[workerId] = { since: now(), overdue: false };
    const ms = pcAwayMs(entry);
    if (ms <= 0) return;   // 0: wait for it however long
    entry.timers['pcAway:' + workerId] = setTimeout(() => { pcOverdue(entry, workerId).catch(() => { /* best effort */ }); }, Math.min(ms, 2 ** 31 - 1));
    entry.timers['pcAway:' + workerId].unref?.();
  }
  function clearPcAway(entry, workerId) {
    clearTimeout(entry.timers['pcAway:' + workerId]);
    delete entry.timers['pcAway:' + workerId];
    if (entry.live.pcAway) delete entry.live.pcAway[workerId];
  }
  /** Who waits for a PC (held on it), by employee id. */
  const heldOn = (entry, workerId) => Object.entries(entry.live.employees).filter(([, e]) => e.workerHeld && (!workerId || e.workerHeld.worker === workerId)).map(([id]) => id);
  /** The PCs this run waits for, for the summary (and the Details' "Move to this server"). */
  function pcsAwayOf(entry) {
    return Object.entries(entry.live.pcAway || {}).map(([workerId, a]) => {
      const who = heldOn(entry, workerId);
      return who.length ? { workerId, worker: pcName(workerId), since: a.since, minutes: Math.round(pcAwayMs(entry) / minuteMs), overdue: !!a.overdue, employees: who.map(id => nameOf(entry, id)) } : null;
    }).filter(Boolean);
  }
  /** The PC has been away that long: the person is told, and may move its steps here. */
  function pcOverdue(entry, workerId) {
    return locked(entry, async () => {
      const a = entry.live.pcAway && entry.live.pcAway[workerId];
      if (!a || !UNFINISHED.has(st(entry).status) || st(entry).status === 'crashed') return;
      if (pcOnline(workerId)) { clearPcAway(entry, workerId); writeCache(entry); return; }
      const who = heldOn(entry, workerId);
      if (!who.length) { clearPcAway(entry, workerId); writeCache(entry); return; }
      a.overdue = true;
      const name = pcName(workerId);
      const mins = Math.round(pcAwayMs(entry) / minuteMs);
      commit(entry, { type: 'worker-away', worker: workerId, name, minutes: mins, employees: who.map(id => nameOf(entry, id)) });
      notify('worker-away', summary(entry), `Factory "${st(entry).snapshot.name}": the PC ${name} has been offline for ${mins} minute${mins === 1 ? '' : 's'}; ${who.map(id => nameOf(entry, id)).join(', ')} wait${who.length === 1 ? 's' : ''} for it. Move ${who.length === 1 ? 'that step' : 'those steps'} to this server from the run's Details ("Move to this server"), or let it wait.`);
    });
  }

  /**
   * Move the steps a PC holds to this server ("Move to this server"): their
   * chats there are given up (what they did since their last handoff stays on
   * the PC), and each step starts again here, from the run's worktree, with a
   * recovery prompt. Those people stay on this server for the rest of the run.
   * workerId '' : every PC this run waits for.
   */
  async function moveToServer(runId, { worker: want = '' } = {}) {
    const entry = runs.get(runId);
    if (!entry) return { ok: false, error: 'Run not found.' };
    if (!workersApi) return { ok: false, error: 'This run has no steps on a PC.' };
    let workerId = String(want || '');
    if (workerId) { let w = null; try { w = workersApi.resolve(workerId); } catch { w = null; } if (w && w.id) workerId = String(w.id); }
    let resumeFor = '';
    const r = await locked(entry, async () => {
      if (!UNFINISHED.has(st(entry).status) || st(entry).status === 'crashed') return { ok: false, error: `The run is ${st(entry).status}.` };
      const ids = new Set(heldOn(entry, workerId));
      // The Director on that PC, away with the run paused for it, counts too.
      const m = entry.live.employees[MANAGER_ID];
      const p = rr(entry).paused;
      if (m && m.where && (!workerId || m.where === workerId) && !pcOnline(m.where) && p && p.by === 'worker') ids.add(MANAGER_ID);
      if (!ids.size) return { ok: false, error: workerId ? `Nothing in this run waits for ${pcName(workerId)}.` : 'Nothing in this run waits for a PC.' };
      const pcs = new Set();
      const moved = entry.live.moved || (entry.live.moved = new Set());
      const starts = [];
      for (const eid of ids) {
        const emp = entry.live.employees[eid];
        const pcId = emp.workerHeld?.worker || emp.where;
        if (pcId) pcs.add(pcId);
        const ef = emp.workerHeld?.ef || (emp.busy ? activationFor(entry, emp.busy) : null);
        const recovery = emp.workerHeld?.pending ? emp.workerHeld.recovery : null;
        moved.add(eid);
        if (emp.chatId) {
          const old = emp.chatId;
          unwatch(entry, old); chats.delete(old); emp.chatId = '';
          try { await agents.close(old); } catch { /* the PC is away */ }
        }
        emp.workerHeld = null; emp.where = ''; emp.pc = null; emp.pcChat = ''; emp.pcTree = null; emp.busy = null; emp.nudged = false;
        // Their step starts again on this server (here, or on resume when the run was paused for
        // the Director's PC): a failed turn on the PC is behind them. For every moved person, before any early return.
        settleFailedTurn(entry, eid);
        if (ef && activationFor(entry, ef.tokenId)) starts.push({ eid, emp, ef, recovery });
      }
      const names = [...pcs].map(pcName);
      commit(entry, { type: 'worker-moved', worker: workerId || [...pcs].join(','), name: names.join(', '), employees: [...ids].map(id => nameOf(entry, id)) });
      for (const id of pcs) clearPcAway(entry, id);
      const why = `the PC you ran on (${names.join(', ') || 'a PC'}) stayed offline, so your step moved to the Crundi server. What you did there since your last handoff did not come back; the run's worktree has everything handed off so far`;
      if (ids.has(MANAGER_ID) && p && p.by === 'worker') {
        // The run was paused for the Director's PC: resume starts everyone again.
        resumeFor = `the PC the Director ran on (${names.join(', ')}) stayed offline, so the Director moved to this server`;
        const mgr = entry.live.employees[MANAGER_ID];
        if (!mgr.chatId) { const sres = await ensureSession(entry, MANAGER_ID, { pc: null }); if (!sres.ok) return { ok: false, error: `Could not start the Director here: ${sres.error}` }; }
        return { ok: true };
      }
      for (const x of starts) {
        if (isHeld(entry.rec)) continue;   // resume() starts it
        await startStep(entry, x.emp, x.ef, { recovery: x.recovery || await recoveryFor(entry, x.eid, x.ef, why, '') });
      }
      await drain(entry);
      return { ok: true };
    });
    if (!r.ok) return r;
    if (resumeFor) await resume(runId, { reason: resumeFor });
    return { ok: true, run: summary(entry) };
  }

  /** The Director's PC is away: the whole run pauses until it is back. */
  function pauseForPc(entry, pc) {
    if (!['running', 'waiting'].includes(st(entry).status) || rr(entry).paused) return;
    commit(entry, { type: 'pause', by: 'worker', worker: pc.id, reason: `the PC the Director runs on (${pc.name}) is offline` });
    clearClock(entry);
    notify('paused', summary(entry), `Factory "${st(entry).snapshot.name}" paused: the PC its Director runs on (${pc.name}) is offline. It carries on when the PC is back.`);
  }

  async function onWorkerChange(workerId, online) {
    if (!workerId) return;
    for (const entry of [...runs.values()]) {
      if (!UNFINISHED.has(st(entry).status) || st(entry).status === 'crashed') continue;
      if (online) await workerBack(entry, workerId);
      else await workerGone(entry, workerId);
    }
  }

  /**
   * A PC went offline: the steps on it are held (seats released, never
   * nudged or escalated), the rest of the run carries on. The Director on it
   * pauses the run. Its chats may still be working there; they are told to
   * carry on (or restarted with a recovery prompt) when it is back.
   */
  function workerGone(entry, workerId) {
    return locked(entry, async () => {
      if (!UNFINISHED.has(st(entry).status) || st(entry).status === 'crashed') return;
      const held = [];
      let manager = false;
      for (const [eid, emp] of Object.entries(entry.live.employees)) {
        if (eid === GATEKEEPER_ID || emp.where !== workerId || emp.workerHeld) continue;
        if (eid === MANAGER_ID) {
          if (!emp.chatId) continue;
          manager = true;
        } else if (!emp.busy) continue;
        emp.workerHeld = { worker: workerId, name: pcName(workerId), pending: false, since: now() };
        held.push(eid);
      }
      if (!held.length) return;
      const name = pcName(workerId);
      const names = held.map(id => nameOf(entry, id));
      commit(entry, { type: 'worker-offline', worker: workerId, name, employees: names });
      armPcAway(entry, workerId);
      if (manager) pauseForPc(entry, { id: workerId, name });
      else notify('worker-offline', summary(entry), `Factory "${st(entry).snapshot.name}": the PC ${name} went offline. ${names.join(', ')} wait${names.length === 1 ? 's' : ''} for it; the rest of the run carries on.`);
      await releaseSeats(entry);
    });
  }

  /** A PC is back: its held steps carry on (recovery prompt), and a run its Director's absence paused resumes. */
  async function workerBack(entry, workerId) {
    const name = pcName(workerId);
    const why = `the PC you run on (${name}) went offline for a while and is back now`;
    let resumeRun = false;
    await locked(entry, async () => {
      if (!UNFINISHED.has(st(entry).status) || st(entry).status === 'crashed') return;
      clearPcAway(entry, workerId);
      const back = Object.entries(entry.live.employees).filter(([, e]) => e.workerHeld?.worker === workerId);
      const p = rr(entry).paused;
      resumeRun = !!(p && p.by === 'worker' && p.worker === workerId);
      if (!back.length && !resumeRun) return;
      commit(entry, { type: 'worker-online', worker: workerId, name, employees: back.map(([id]) => nameOf(entry, id)) });
      for (const [eid, emp] of back) {
        const wh = emp.workerHeld;
        emp.workerHeld = null;
        const ef = wh.ef || (emp.busy ? activationFor(entry, emp.busy) : null);
        // (Its step is gone meanwhile, or starts again below: a failed turn from before the PC went away is behind them.)
        if (!ef || !activationFor(entry, ef.tokenId)) { if (!emp.busy || !ef || emp.busy === ef.tokenId) { emp.busy = null; settleFailedTurn(entry, eid); } continue; }
        const alive = !!(emp.chatId && agents.isAlive(emp.chatId));
        if (wh.pending || !alive) {
          // Its chat ended while away: what it did there comes back first,
          // then a new chat carries on from it (--resume on the PC).
          if (!wh.pending && emp.pcChat) {
            const got = await bringBack(entry, emp.pcChat, ef.ws, emp.pcBase, emp);
            if (got.ok) await git.commitAll(wsPath(entry, ef.ws), `factory: work brought back from ${name}`, excl(entry));
            else entry.live.error = `Could not bring back ${nameOf(entry, eid)}'s work from ${name}: ${got.error}`;
          }
          emp.busy = null;
          settleFailedTurn(entry, eid);
          if (isHeld(entry.rec)) continue;   // resume() starts it
          await startStep(entry, emp, ef, { recovery: wh.pending ? wh.recovery : await recoveryFor(entry, eid, ef, why, '') });
          continue;
        }
        if (isHeld(entry.rec)) { if (eid !== MANAGER_ID) emp.pauseHeld = true; continue; }   // resume() tells them
        if (agents.state(emp.chatId) === 'idle') await startStep(entry, emp, ef, { recovery: await recoveryFor(entry, eid, ef, why, '') });
        else sendTo(emp.chatId, `[Factory] ${why[0].toUpperCase() + why.slice(1)}. Carry on with your step.`);
      }
      if (!resumeRun) await drain(entry);
    });
    if (resumeRun) await resume(st(entry).id, { reason: `the PC the Director runs on (${name}) went offline; it is back now` });
  }

  async function ensureSession(entry, employeeId, { fresh = false, reuseId = '', pc, cwd = '', step = '', relaunch = false, newChat = false } = {}) {
    const emp = empOf(entry, employeeId);
    const f = st(entry).snapshot;
    const isManager = employeeId === MANAGER_ID;
    const isGate = employeeId === GATEKEEPER_ID;
    // Bypass is a launch flag: a session started under the other team mode is
    // relaunched on its conversation the next time it is needed.
    const wantSkip = isManager ? rr(entry).managerMode === 'bypass' : !isGate && rr(entry).teamMode === 'bypass';
    // Where the chat runs: given by the step, else where it runs now, else
    // the person's own setting. A PC it does not know: this server.
    if (pc === undefined) pc = emp.chatId && agents.isAlive(emp.chatId) ? (emp.pc ? { ...emp.pc, online: pcOnline(emp.pc.id) } : null) : pcFor(entry, employeeId);
    if (pc && pc.unknown) pc = null;
    const where = pc ? pc.id : '';
    if (emp.chatId && !fresh && !reuseId && !relaunch && agents.isAlive(emp.chatId) && (emp.where || '') === where && (isManager || emp.skip === wantSkip)) return { ok: true, chatId: emp.chatId };
    if (pc && !pc.online) return { ok: false, offline: true, error: `the PC it runs on (${pc.name}) is offline` };
    if (emp.chatId) {
      const uuid = agents.sessionUuid(emp.chatId);
      if (uuid && !fresh) commit(entry, { type: 'session', employeeId, chatId: emp.chatId, sessionUuid: uuid, where: emp.where || '' });
      unwatch(entry, emp.chatId); try { await agents.close(emp.chatId); } catch { /* gone */ } chats.delete(emp.chatId); emp.chatId = '';
    }
    const r = isGate ? gatekeeperEntry(f) : f.roster.find(x => x.id === employeeId);
    if (!r) return { ok: false, error: `Nobody called "${employeeId}" is on the roster.` };
    const known = rr(entry).sessions[employeeId] || {};
    // A conversation is resumed only on the machine that holds it.
    const resume = !fresh && r.memory === 'keep' && known.sessionUuid && (known.where || '') === where ? known.sessionUuid : '';
    const managerMode = rr(entry).managerMode;
    const acFor = !isGate && r.autocompact && !(rr(entry).autocompactOff && rr(entry).autocompactOff[where]) ? r.autocompact : 0;
    const res = await agents.spawn({
      project: st(entry).project,
      runId: st(entry).id,
      short: entry.short || '',
      role: isManager ? 'manager' : 'employee',
      employeeId,
      title: isManager ? `Factory: ${f.name}` : `${r.name} · ${f.name}`,
      // On a PC the chat works in its copy of this folder (the run's branch);
      // the server's other folders do not exist there.
      cwd: pc ? (cwd || rr(entry).worktree) : rr(entry).worktree,
      addDirs: pc ? [] : [rr(entry).root, runDir(st(entry).id)].filter(Boolean),
      ...(pc ? { where: `worker:${pc.id}` } : {}),
      systemPromptExtra: isGate
        ? gatekeeperPrompt({ factory: f, task: rr(entry).cr ? crBrief(rr(entry).cr, f.settings.crTemplate) : st(entry).task, project: st(entry).project, policy: rr(entry).policy, team: f.roster })
        : systemPromptFor({ factory: f, employee: r, project: st(entry).project, paths: paths(entry, employeeId), managerMode, teamMode: rr(entry).teamMode, skills: skillsOf(entry), rules: rulesFor(rr(entry).rules, employeeId) }),
      model: r.model, effort: r.effort,
      // Auto-compact at the person's own size (phase 7a), only when they have
      // one; not where Claude Code turned the flag down before in this run.
      ...(acFor ? { autocompact: acFor } : {}),
      // The factory's own tools, and what the team may do from the start
      // (presets, the project's scripts, hand-written rules), never ask.
      allowedTools: [...r.tools.allow, ...ALLOW_RULES, ...(isGate ? [] : rulesFor(rr(entry).rules, employeeId))],
      // The fixed deny list rides on every chat: it is all that binds a
      // Director in bypass mode, which never asks.
      disallowedTools: [...r.tools.deny, ...DENY_RULES],
      // Employees: edits inside the run's folders are free (acceptEdits with
      // --add-dir), anything else asks, and asking goes to the Director.
      // The Director: bypass if the person chose it, else its own actions ask
      // the person in its chat as usual.
      skipPermissions: wantSkip,
      permissionMode: isManager ? '' : 'acceptEdits',
      background: !isManager,
      resumeId: resume,
      // The Director keeps its chat id across relaunches and recoveries.
      // (A new one when its PC copy starts again from the run's head: the PC
      // keeps a chat's branch for that chat's life.)
      id: reuseId || (isManager && !newChat ? known.chatId || '' : ''),
    });
    if (!res.ok) return { ok: false, error: res.error || 'could not start' };
    emp.chatId = res.id;
    emp.autocompactLaunched = acFor;
    emp.skillsSeen = 0;
    emp.skip = wantSkip;
    emp.where = where;
    emp.pc = pc ? { id: pc.id, name: pc.name } : null;
    if (pc) {
      // The PC's branch for this chat starts here; its work comes back from here.
      emp.pcChat = res.id;
      emp.pcBase = await headOf(cwd || rr(entry).worktree);
      emp.pcTree = null;
      emp.pcStep = step;
    }
    chats.set(res.id, { runId: st(entry).id, employeeId });
    watch(entry, res.id, employeeId);
    commit(entry, { type: 'session', employeeId, chatId: res.id, sessionUuid: resume || ((known.where || '') === where ? known.sessionUuid : '') || '', where });
    return { ok: true, chatId: res.id };
  }

  /**
   * Watch a person's chat for the end of a turn. Idle has to hold for
   * settleMs (the CLI dips through idle between turns). Then: an employee who
   * still owes a handoff is nudged once and escalated the second time; the
   * Director is simply talking to the person.
   */
  function watch(entry, chatId, employeeId) {
    let timer = null;
    let prev = '';
    try { prev = agents.state(chatId) || ''; } catch { /* not there yet */ }
    const fn = (ev) => {
      if (!ev) return;
      if (ev.type === 'exit') { clearTimeout(timer); recordUsage(entry, chatId, employeeId); return onExit(entry, chatId, employeeId, ev); }
      if (ev.type !== 'state') return;
      const was = prev;
      prev = ev.state;
      if (ev.state === 'idle') recordUsage(entry, chatId, employeeId);
      // A turn starting from rest (idle, or parked on a background command)
      // with nobody having sent anything: the CLI woke itself.
      if (RESTING.has(was) && !RESTING.has(ev.state) && !sentRecently(chatId)) woke(entry, chatId, employeeId);
      if (ev.state !== 'idle') {
        clearTimeout(timer); timer = null;
        if (employeeId === MANAGER_ID && entry.live.managerIdle) { entry.live.managerIdle = false; writeCache(entry); }
        return;
      }
      if (timer) return;
      timer = setTimeout(() => { timer = null; onSettled(entry, chatId, employeeId); }, settleMs);
    };
    entry.watchers[chatId] = { fn, clear: () => clearTimeout(timer) };
    agents.on(chatId, fn);
  }

  /** The states a chat rests in between turns ('waiting': parked on a background command). */
  const RESTING = new Set(['idle', 'waiting']);
  /** Did anyone (the runner, the Director through it, or the person) send into this chat just now? */
  function sentRecently(chatId) {
    let person = 0;
    try { person = agents.sentAt ? Number(agents.sentAt(chatId)) || 0 : 0; } catch { /* unknown */ }
    return Date.now() - Math.max(lastSent.get(chatId) || 0, person) < wokeGraceMs;
  }

  /**
   * Someone's chat started a turn on its own (a background build finishing)
   * while they are meant to be still: the run is paused, or the Director told
   * them to wait. Told to hold, in the words of the Director's hold, and
   * stopped first so the message is read now rather than after more work.
   * onSettled leaves them alone afterwards (paused or held), so no stall
   * nudge or escalation follows; resume() or the Director lets them go on.
   */
  function woke(entry, chatId, employeeId) {
    if (entry.live.employees[employeeId]?.workerHeld) return;   // its PC is away; told when it is back
    if (!rr(entry).paused && !entry.live.employees[employeeId]?.held) return;   // the usual case: nothing to do
    return locked(entry, async () => {
      const emp = entry.live.employees[employeeId];
      if (employeeId === MANAGER_ID || !emp || emp.chatId !== chatId || !emp.busy) return;
      if (!UNFINISHED.has(st(entry).status) || st(entry).status === 'crashed') return;
      const paused = !!rr(entry).paused;
      if (!paused && !emp.held) return;
      if (sentRecently(chatId)) return;   // something was sent while this waited for the lock
      if (agents.interrupt) { try { await agents.interrupt(chatId); } catch { /* it may have just ended */ } }
      if (paused) emp.pauseHeld = true;
      const why = paused ? 'The run is paused' : 'The Director told you to wait';
      const sent = sendTo(chatId, `[Factory] ${why}, and your chat started a new turn on its own (a background command finishing, most likely). Your turn was stopped for this message.\n\n${holdText(paused ? 'the run is resumed' : 'the Director tells you to carry on')}`);
      if (sent && sent.ok === false) return;
      commit(entry, { type: 'hold', employeeId, why: paused ? 'paused' : 'held' });
      writeCache(entry);
    });
  }

  /** What a held employee is told: the Director's hold, until whatever lets them go. */
  function holdText(until) {
    return `Stop where you are and wait. Do not hand off and do nothing else until ${until}; your work so far stays as it is.`;
  }

  /** What a chat has cost so far, into the journal when it changed (each turn's end). */
  function recordUsage(entry, chatId, employeeId) {
    if (!agents.usage) return;
    let u;
    try { u = agents.usage(chatId); } catch { return; }
    if (!u) return;
    const prev = (rr(entry).usage || {})[chatId];
    if (prev && prev.costUsd === u.costUsd && prev.turns === u.turns) return;
    commit(entry, { type: 'usage', chatId, employeeId, costUsd: u.costUsd, turns: u.turns, durationMs: u.durationMs || 0 });
  }

  function unwatch(entry, chatId) {
    const w = entry.watchers[chatId];
    if (!w) return;
    const eid = chats.get(chatId)?.employeeId;
    if (eid) recordUsage(entry, chatId, eid);
    w.clear();
    try { agents.off(chatId, w.fn); } catch { /* gone */ }
    delete entry.watchers[chatId];
  }

  /**
   * The failed turn the run was showing is settled (that person handed off,
   * their step was taken away, or the run finished): its text is cleared,
   * but only if it is still what the run shows. Another error that replaced
   * it meanwhile ("Could not message ...") stays as it is.
   * who: only when the failed turn on record is that person's ('' = whoever's).
   */
  function settleFailedTurn(entry, who = '') {
    if (!entry.live.errorBy || (who && entry.live.errorBy !== who)) return;
    if (entry.live.error === entry.live.errorOwn) entry.live.error = '';
    entry.live.errorBy = '';
    entry.live.errorOwn = '';
  }

  function onSettled(entry, chatId, employeeId) {
    return locked(entry, async () => {
      const emp = entry.live.employees[employeeId];
      if (!emp || emp.chatId !== chatId || !emp.busy || !UNFINISHED.has(st(entry).status)) return;
      // Paused (by the person, or the usage limit cutting a turn short): a
      // stopped turn is expected. resume() picks them up.
      if (rr(entry).paused || st(entry).status === 'crashed') return;
      // A turn that ended with an error (Claude Code's is_error: auto mode
      // could not check an action, and the like) is a failed step, not a
      // quiet stop: the run says so with the reason, and whoever is told
      // next is told why.
      const failed = agents.lastTurnFailed ? String(agents.lastTurnFailed(chatId) || '').slice(0, 600) : '';
      const name = nameOf(entry, employeeId);
      if (failed) {
        // Shown on the run until that person hands off, and a line of its history for good.
        entry.live.error = `${name}'s turn failed: ${failed}`;
        entry.live.errorBy = employeeId;
        entry.live.errorOwn = entry.live.error;   // the failed turn's own text: only that is cleared later, never another error that replaced it
        commit(entry, { type: 'step-failed', employeeId, reason: failed });
      }
      if (employeeId === MANAGER_ID) {
        entry.live.managerIdle = true;
        writeCache(entry);
        return;
      }
      if (emp.held || emp.workerHeld) return;   // told by the Director to wait, or its PC is away: idle on purpose
      if (!emp.nudged) {
        emp.nudged = true;
        sendTo(chatId, nudgeMessage(failed));
        if (failed) writeCache(entry);
        return;
      }
      await escalateToken(entry, emp.busy, failed ? `${name}'s step failed twice. The last turn ended with an error: ${failed}` : `${name} stopped twice without handing off.`, employeeId);
    });
  }

  function onExit(entry, chatId, employeeId, ev = null) {
    return locked(entry, async () => {
      const emp = entry.live.employees[employeeId];
      unwatch(entry, chatId);
      chats.delete(chatId);
      dropPermissions(entry, (p) => p.chatId === chatId, '');
      if (!emp || emp.chatId !== chatId) return;
      emp.chatId = '';
      if (!UNFINISHED.has(st(entry).status) || st(entry).status === 'crashed') return;
      // Ended because its PC went away: held until the PC is back, never a
      // crash or an escalation.
      if (emp.where && workersApi && (emp.workerHeld || !pcOnline(emp.where))) {
        const pc = { id: emp.where, name: pcName(emp.where) };
        // Its conversation is picked up again on the PC (--resume) when it is back.
        let uuid = '';
        try { uuid = agents.sessionUuid(chatId) || ''; } catch { uuid = ''; }
        if (uuid) commit(entry, { type: 'session', employeeId, chatId, sessionUuid: uuid, where: emp.where });
        if (!emp.workerHeld && (emp.busy || employeeId === MANAGER_ID)) emp.workerHeld = { worker: pc.id, name: pc.name, pending: false, since: now() };
        if (emp.workerHeld) armPcAway(entry, pc.id);
        if (employeeId === MANAGER_ID) pauseForPc(entry, pc);
        writeCache(entry);
        await releaseSeats(entry);
        return;
      }
      // A Claude Code without --autocompact (an older one on a PC) refused
      // the person's auto-compact size and stopped at once: started again
      // without it, the step given again, and said once in the run's history.
      if (ev && ev.autocompactRefused && emp.autocompactLaunched) {
        emp.autocompactLaunched = 0;
        const where = emp.where || '';
        commit(entry, { type: 'autocompact-off', employeeId, where, worker: where ? pcName(where) : '', name: nameOf(entry, employeeId) });
        const ef = emp.busy ? activationFor(entry, emp.busy) : null;
        emp.busy = null;
        if (ef) { await startStep(entry, emp, ef); return; }
        if (employeeId === MANAGER_ID) { const m = await ensureSession(entry, MANAGER_ID); if (m.ok) return; }
        return;
      }
      // A chat on a PC that ended with a reason (the PC refused it, its folder
      // could not be prepared): the reason is what there is to act on, so it
      // goes where "ended unexpectedly" used to hide it.
      const end = pcEnd(emp.where, chatId);
      if (employeeId === MANAGER_ID) {
        const why = end ? ` on ${pcName(emp.where)}: ${end.reason}` : '';
        entry.live.error = `The Director's chat ended${why || '.'}`;
        commit(entry, { type: 'crash', reason: `the Director's chat ended${why}` });
        notify('crashed', summary(entry), `Factory "${st(entry).snapshot.name}" stopped: the Director's chat ended${why || '.'}`);
        scheduleAutoRecover(entry);
        return;
      }
      if (emp.busy) {
        const name = st(entry).snapshot.roster.find(r => r.id === employeeId)?.name || employeeId;
        const reason = !end ? `${name}'s session ended unexpectedly in the middle of a step.`
          : end.started ? `${name}'s session on ${pcName(emp.where)} ended in the middle of a step: ${end.reason}`
            : `${name}'s step could not start on ${pcName(emp.where)}: ${end.reason}`;
        await escalateToken(entry, emp.busy, reason, employeeId);
      }
    });
  }

  // ─── Effects ───

  /**
   * Carry out pending effects, oldest first, each ticked off with an
   * effect-done event that carries its result. Activations wait while the run
   * is held. Events committed while draining (an escalation after a merge
   * conflict) add effects that the same loop picks up next.
   */
  async function drain(entry) {
    if (entry.draining) return;
    entry.draining = true;
    try {
      for (;;) {
        if (!UNFINISHED.has(st(entry).status) || st(entry).status === 'crashed') break;
        const held = isHeld(entry.rec);
        const ef = rr(entry).pending.find(e => !(held && e.type === 'activate'));
        if (!ef) break;
        await runOne(entry, ef);
      }
    } finally {
      entry.draining = false;
    }
    collect(entry);
    await releaseSeats(entry);
  }

  async function runOne(entry, ef) {
    let result;
    let after = null;
    try {
      switch (ef.type) {
        case 'activate': await activate(entry, ef); break;
        case 'workspace': result = await makeWorkspace(entry, ef); break;
        case 'merge': {
          result = await mergeWorkspaces(entry, ef);
          // A conflict is never dropped: it goes to the continuation, or, if
          // that token is gone meanwhile, to the Director's chat.
          if (result.conflicts.length && !ef.abort) after = () => (st(entry).tokens.some(t => t.id === ef.contTokenId)
            ? escalateToken(entry, ef.contTokenId, result.reason)
            : tellDirector(entry, result.reason));
          break;
        }
        case 'cancel': await cancelTokens(entry, ef); break;
        case 'ask': notify('ask', summary(entry), `Factory "${st(entry).snapshot.name}" asks: ${ef.prompt}`); break;
        case 'wait': result = waitPlan(ef); after = () => armWait(entry, ef.tokenId); break;
        case 'finish': await onFinish(entry, ef); break;
        default: break;
      }
    } catch (err) {
      entry.live.error = `${ef.type}: ${err.message}`;
    }
    commit(entry, { type: 'effect-done', effectId: ef.id, ...(result ? { result } : {}) });
    if (after) await after();
  }

  async function activate(entry, ef) {
    // The token may have moved on since this was queued (a cancelled branch).
    const t = st(entry).tokens.find(x => x.id === ef.tokenId);
    if (!t || (t.status !== 'work' && t.status !== 'answer')) return;
    const emp = empOf(entry, ef.employeeId);
    if (emp.busy && emp.busy !== ef.tokenId) { emp.queue.push(ef); return; }
    await startStep(entry, emp, ef);
  }

  async function startStep(entry, emp, ef, { recovery = null } = {}) {
    // A step on a worker PC: offline, it waits for the PC (and holds no seat).
    let pc = pcFor(entry, ef.employeeId, ef.nodeId);
    if (pc && pc.unknown) {
      entry.live.error = `${nameOf(entry, ef.employeeId)} runs on "${pc.want}", a PC this server does not know, so the step runs on this server.`;
      pc = null;
    }
    if (pc && !pc.online) { holdForPc(entry, emp, ef, pc, recovery); return; }
    // The person's limit on people working at once: wait for a free seat.
    if (ef.employeeId !== MANAGER_ID && !emp.busy && seatsFull(entry)) {
      if (!entry.live.seats.some(x => x.ef.tokenId === ef.tokenId)) entry.live.seats.push({ ef, recovery });
      writeCache(entry);
      return;
    }
    const r = st(entry).snapshot.roster.find(x => x.id === ef.employeeId);
    const fresh = !!(r && r.memory === 'fresh' && ef.employeeId !== MANAGER_ID && emp.chatId);
    // Anyone on a PC whose chat lives on there (the Director always; anyone a
    // run hands steps to on one token) keeps its copy of the run's branch on
    // the PC, which falls behind as others hand off. Before each step: their
    // work comes back and is committed here, and if the run's branch has moved
    // on from their copy, their folder on the PC is brought up to the run's
    // head in place (build caches kept). An older worker that cannot do that:
    // a fresh chat from the run's head (the conversation carries on with
    // --resume). A chat that is not alive any more: a fresh one on a new step.
    let relaunch = false, newChat = false, synced = null, leftOnPc = '';
    const livePc = !!(pc && emp.chatId && emp.where === pc.id && agents.isAlive(emp.chatId));
    if (livePc && agents.state(emp.chatId) === 'idle') {
      const behind = await pcBehind(entry, emp, ef, pc);
      if (behind) {
        leftOnPc = behind.error || '';
        const sy = typeof workersApi.syncChat === 'function'
          ? await workersApi.syncChat(emp.chatId, { cwd: wsPath(entry, ef.ws) })
          : { ok: false, unsupported: true, error: 'no syncChat' };
        if (sy.ok) {
          emp.pcBase = behind.head;
          emp.pcTree = null;   // its folder is the run's head now, nothing of its own in it
          synced = { head: behind.head, stashed: !!sy.stashed };
          commit(entry, { type: 'worker-resync', worker: pc.id, name: pc.name, employees: [nameOf(entry, ef.employeeId)], head: behind.head, inPlace: true });
        } else if (sy.offline && !pcOnline(pc.id)) {
          // It went away while its folder was being brought up to date: the step waits for it.
          holdForPc(entry, emp, ef, pc, recovery);
          return;
        } else {
          if (!sy.unsupported) entry.live.error = `Could not bring ${nameOf(entry, ef.employeeId)}'s folder on ${pc.name} up to date (${sy.error}); starting a fresh chat there from the run's head.`;
          relaunch = true; newChat = true;
          commit(entry, { type: 'worker-resync', worker: pc.id, name: pc.name, employees: [nameOf(entry, ef.employeeId)], head: behind.head, inPlace: false });
        }
      }
    } else if (pc && ef.employeeId !== MANAGER_ID && emp.chatId && emp.pcStep !== ef.tokenId) {
      relaunch = true;
    }
    const s = await ensureSession(entry, ef.employeeId, { fresh, pc, cwd: wsPath(entry, ef.ws), step: ef.tokenId, relaunch, newChat });
    if (!s.ok && s.offline && pc) { holdForPc(entry, emp, ef, pc, recovery); return; }
    if (!s.ok) {
      entry.live.error = s.error;
      if (ef.employeeId !== MANAGER_ID) await escalateToken(entry, ef.tokenId, `Could not start ${r?.name || ef.employeeId}: ${s.error}`);
      return;
    }
    emp.busy = ef.tokenId;
    emp.nudged = false;
    if (ef.employeeId === MANAGER_ID) entry.live.managerIdle = false;
    const notice = rr(entry).notices[ef.tokenId] || '';
    const msg = stepMessage({
      run: st(entry), effect: ef, req: Engine.requirements(st(entry), ef.tokenId),
      wsPath: wsPath(entry, ef.ws), notice, recovery, skills: skillsOf(entry),
      context: await runContextFor(entry, ef),
      cr: crFor(entry, ef, !!recovery),
    });
    const syncedNote = synced ? ` Your folder there was just brought up to the run's head ${String(synced.head).slice(0, 12)}, so what the others committed since your last step is in it${synced.stashed && !leftOnPc ? ' (your uncommitted work had already been brought back here first; a backup is in git stash there)' : ''}.` : '';
    const leftNote = leftOnPc ? ` What you had changed there since your last handoff could not be brought back to the server first (${leftOnPc.slice(0, 300)}), so it is not in your folder now. ${synced ? 'It is kept there: see git stash list and git reflog' : 'It is still in the folder of your earlier chat on that PC'}. Check whether anything in it is still needed, and say so in your handoff.` : '';
    const onPc = pc ? `\n\n[Factory] You run on the PC "${pc.name}", in a copy of the run's branch there: your current folder is your workspace, and paths above under ${wsPath(entry, ef.ws)} mean your current folder. The run's notes and shared folders are on the server and not reachable from this PC. Leave your work in your folder (committed or not); it is brought back to the server when you hand off.${syncedNote}${leftNote}` : '';
    const sent = sendTo(s.chatId, msg + onPc);
    if (sent && sent.ok === false) entry.live.error = `Could not message ${r?.name || ef.employeeId}: ${sent.error}`;
    else if (notice) commit(entry, { type: 'notice-clear', tokenId: ef.tokenId });
  }

  /**
   * Someone's PC work, brought into the step's worktree and committed.
   * { head } when that worktree is no longer at what their PC copy is at
   * (someone handed off meanwhile, or their uncommitted work was committed
   * here), else null. Work that cannot be brought back is never "not behind":
   * { head, error }, so the step does not start in a folder left as it was.
   */
  async function pcBehind(entry, emp, ef, pc) {
    const ws = wsPath(entry, ef.ws);
    const who = nameOf(entry, ef.employeeId);
    const got = await bringBack(entry, emp.chatId, ef.ws, emp.pcBase, emp);
    if (!got.ok) {
      entry.live.error = `Could not bring back ${who}'s work from ${pc.name}: ${got.error}`;
      return { head: await headOf(ws), error: got.error };
    }
    try {
      const c = await git.commitAll(ws, `factory: ${who}'s work brought back from ${pc.name}`, excl(entry));
      if (c.ok) broughtBack(emp, emp.chatId, got);
    } catch { /* nothing to commit */ }
    const head = await headOf(ws);
    const pcHead = got.head || emp.pcBase || '';
    if (!head || head === pcHead) return null;
    return { head };
  }

  // ─── Usage limits (the person's choice, per factory, changeable per run) ───

  /** The limits in force for a run: changed on the run, else the factory's. */
  function limitsOf(entry) {
    return normalizeLimits(rr(entry).limits || st(entry).snapshot.settings.limits);
  }

  /** How many people may work at once right now (Infinity: no limit). */
  function seatLimit(entry) {
    const L = limitsOf(entry);
    let n = L.maxParallel > 0 ? L.maxParallel : Infinity;
    const five = usageNow?.fiveHour?.utilization;
    if (L.oneAtATimeAbove > 0 && Number.isFinite(five) && five >= L.oneAtATimeAbove) n = Math.min(n, 1);
    return n;
  }

  function busyPeople(entry) {
    // A step held for its PC holds no seat.
    return Object.entries(entry.live.employees).filter(([id, e]) => id !== MANAGER_ID && id !== GATEKEEPER_ID && e.busy && !e.workerHeld).length;
  }

  function seatsFull(entry) { return busyPeople(entry) >= seatLimit(entry); }

  /** Start whoever waits for a seat, as far as the limit allows. */
  async function releaseSeats(entry) {
    if (isHeld(entry.rec) || !UNFINISHED.has(st(entry).status) || st(entry).status === 'crashed') return;
    while (entry.live.seats.length && !seatsFull(entry)) {
      const { ef, recovery } = entry.live.seats.shift();
      const t = st(entry).tokens.find(x => x.id === ef.tokenId);
      if (!t || (t.status !== 'work' && t.status !== 'answer')) continue;
      await startStep(entry, empOf(entry, ef.employeeId), ef, { recovery });
    }
    writeCache(entry);
  }

  /** Change a running run's limits (the Details drawer, or the Director on the person's word). */
  async function setLimits(runId, limits) {
    const entry = runs.get(runId);
    if (!entry) return { ok: false, error: 'Run not found.' };
    return locked(entry, async () => {
      const next = normalizeLimits({ ...limitsOf(entry), ...(limits || {}) });
      commit(entry, { type: 'limits', limits: next });
      await releaseSeats(entry);
      return { ok: true, run: summary(entry) };
    });
  }

  /** The run's loops, as summary() and the Director's status show them. */
  function loopsView(entry) {
    return Engine.loopsOf(st(entry), Object.keys(rr(entry).runLimits?.edges || {}));
  }

  /** The run's caps in force: the time and handoff limits, and what is used. */
  function capsView(entry) {
    const r = rr(entry), s = st(entry);
    const t = r.time;
    const usedMs = t.activeMs + (t.since ? Math.max(0, Date.now() - Date.parse(t.since)) : 0);
    return {
      maxMinutes: t.maxMinutes + (r.capMinutesExtra || 0), usedMinutes: Math.floor(usedMs / 60_000),
      maxHandoffs: s.snapshot.settings.caps.maxHandoffs + (r.capExtra || 0), handoffs: s.handoffs,
    };
  }

  /**
   * Raise (or lift) a running run's loop limits and caps, for this run only:
   * edges { edgeId: maxRounds, 0 = no limit }, maxMinutes, maxHandoffs (the
   * run's whole limit from now on). A loop may not go below the rounds it has
   * used, a cap not below what is used. A run held at a cap that now has room
   * carries on; the Director is told what changed. by: 'person' | 'manager'.
   */
  async function setRunLimits(runId, { edges = null, maxMinutes, maxHandoffs } = {}, { by = 'person' } = {}) {
    const entry = runs.get(runId);
    if (!entry) return { ok: false, error: 'Run not found.' };
    return locked(entry, async () => {
      const s = st(entry), r = rr(entry);
      if (!UNFINISHED.has(s.status)) return { ok: false, error: 'This run has ended; there are no limits left to change.' };
      if (edges != null && (typeof edges !== 'object' || Array.isArray(edges))) return { ok: false, error: 'edges must be an object: { connectionId: rounds }.' };
      const ev = { type: 'run-limits', by: by === 'manager' ? 'manager' : 'person', edges: {} };
      const lines = [];
      const loops = new Map(Engine.loopsOf(s, Object.keys(edges || {}).filter(id => s.snapshot.edges.some(e => e.id === id))).map(l => [l.edgeId, l]));
      for (const [id, raw] of Object.entries(edges || {})) {
        const n = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw;
        const chk = Engine.setLoopLimit(s, id, n);
        if (!chk.ok) return { ok: false, error: chk.error };
        if (chk.before === n) continue;
        ev.edges[id] = n;
        const l = loops.get(id);
        lines.push(`the loop "${l?.from || '?'}" -> "${l?.to || '?'}" (${id}) ${n === 0 ? 'has no limit now' : `may go round ${n} time${n === 1 ? '' : 's'} now`} (it has used ${chk.used}${chk.before ? ` of ${chk.before}` : ''})`);
      }
      const caps = capsView(entry);
      const num = (v) => (v === undefined || v === null || v === '' ? null : Number(v));
      const mm = num(maxMinutes), mh = num(maxHandoffs);
      if (mm !== null) {
        if (!Number.isInteger(mm) || mm < 1 || mm > 7 * 24 * 60) return { ok: false, error: 'maxMinutes is a whole number of minutes from 1 to 10080 (a week).' };
        if (mm <= caps.usedMinutes) return { ok: false, error: `The run has already been at work for ${caps.usedMinutes} minutes; give it more than that.` };
        if (mm !== caps.maxMinutes) { ev.maxMinutes = mm; lines.push(`the run's time limit is ${mm} minutes now (${caps.usedMinutes} used)`); }
      }
      if (mh !== null) {
        if (!Number.isInteger(mh) || mh < 1 || mh > 10_000) return { ok: false, error: 'maxHandoffs is a whole number from 1 to 10000.' };
        if (mh <= caps.handoffs) return { ok: false, error: `The run has already made ${caps.handoffs} handoffs; give it more than that.` };
        if (mh !== caps.maxHandoffs) { ev.maxHandoffs = mh; lines.push(`the run may make ${mh} handoffs now (${caps.handoffs} made)`); }
      }
      if (!lines.length) return { ok: true, run: summary(entry), message: 'Nothing changed: those are the limits already.' };
      const wasHeld = r.capHit;
      commit(entry, ev);
      startClock(entry);
      const released = !!wasHeld && !rr(entry).capHit;
      const who = ev.by === 'manager' ? 'On the person\'s word, you changed this run\'s limits' : 'The person changed this run\'s limits';
      const note = `${who}: ${lines.join('; ')}.${released ? ' The run had stopped at its limit and carries on now.' : ''}`;
      let told = new Set();
      if (released && !rr(entry).paused) told = await wakeAfterHold(entry, note);
      const mgr = entry.live.employees[MANAGER_ID];
      if (ev.by === 'person' && !told.has(MANAGER_ID) && mgr?.chatId && agents.isAlive(mgr.chatId)) {
        const route = Object.keys(ev.edges).length ? ' If you were waiting on a loop that had reached its limit, you can route through it again now.' : '';
        sendTo(mgr.chatId, `[Factory] ${note}${route}`);
      }
      writeCache(entry);
      return { ok: true, run: summary(entry), message: note };
    });
  }

  /**
   * The change request as a step carries it: in full for the Director's first
   * step (and after a recovery), as a brief with the file's path otherwise.
   */
  function crFor(entry, ef, recovering) {
    const cr = rr(entry).cr;
    if (!cr) return null;
    const t = st(entry).snapshot.settings.crTemplate;
    const first = ef.employeeId === MANAGER_ID && ef.mode === 'work' && !st(entry).history.some(h => h.type === 'handoff');
    return first || (recovering && ef.employeeId === MANAGER_ID) ? { full: true, text: crMarkdown(cr, t) } : { full: false, text: crBrief(cr, t, cr.file) };
  }

  /** A small port range per workspace, so parallel dev servers do not collide. */
  function portRange(entry, wsId) {
    let h = 0;
    for (const ch of st(entry).id + '|' + wsId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const base = 4300 + (h % 60) * 10;   // 4300-4899, clear of 8888 and the low ports
    return [base, base + 9];
  }

  /**
   * What a person needs to orient: where the run started and what it changed,
   * what changed since their own last step, the shared folder, the review
   * findings, where to run commands and which ports to use.
   */
  async function runContextFor(entry, ef) {
    const r = rr(entry), s = st(entry);
    const ws = wsPath(entry, ef.ws);
    const clip = (t, n) => t.split('\n').filter(Boolean).slice(-n).join('\n');
    let diffStat = '', since = '', sinceStat = '';
    try {
      const d = await git.git(['diff', '--stat=100', `${r.baseCommit}..HEAD`, '--', '.', ':(exclude).claude/skills'], ws);
      diffStat = clip(d.stdout, 25);
      const last = [...s.history].reverse().find(h => (h.type === 'handoff' || h.type === 'delegate-done') && h.by === ef.employeeId && h.commit);
      if (last) {
        since = last.commit;
        const d2 = await git.git(['diff', '--stat=100', `${last.commit}..HEAD`, '--', '.', ':(exclude).claude/skills'], ws);
        sinceStat = clip(d2.stdout, 25) || '(nothing changed since)';
      }
    } catch { /* best effort */ }
    let shared = [];
    try {
      const dir = join(runDir(s.id), 'shared');
      shared = readdirSync(dir).filter(n => !n.startsWith('.')).slice(0, 20).map(n => ({ name: n, at: statSync(join(dir, n)).mtimeMs }));
    } catch { shared = []; }
    return {
      base: r.baseCommit, parentBranch: r.parentBranch, diffStat, since, sinceStat, shared,
      cd: ws, branchStep: ef.ws !== 'main' && ws !== r.worktree, ports: portRange(entry, ef.ws),
      ledger: Engine.ledgerOf(s).items,
    };
  }

  function wsPath(entry, wsId) {
    const ws = rr(entry).ws;
    return (ws[wsId] || ws.main || {}).path || rr(entry).worktree;
  }

  async function makeWorkspace(entry, ef) {
    const ws = rr(entry).ws;
    const parent = ws[ef.parentWs] || ws.main;
    const r = await git.createBranchWorktree({ repo: rr(entry).repo, parentPath: parent.path, root: rr(entry).root, name: ef.name, branchPrefix: rr(entry).branch, key: ef.wsId, ...excl(entry) });
    if (!r.ok) { entry.live.error = r.error; return { shared: true, error: r.error }; }
    if (git.linkProjectSkills) git.linkProjectSkills(rr(entry).repo, r.path);
    return { path: r.path, branch: r.branch };
  }

  /** Something that must not be lost and has nobody else to go to: into the Director's chat. */
  async function tellDirector(entry, text) {
    entry.live.error = String(text).split('\n')[0];
    const m = await ensureSession(entry, MANAGER_ID);
    if (m.ok) sendTo(m.chatId, '[Factory] ' + text);
    writeCache(entry);
  }

  async function mergeWorkspaces(entry, ef) {
    const ws = rr(entry).ws;
    const into = ws[ef.into] || ws.main;
    const merged = [];
    const conflicts = [];
    for (const w of ef.from) {
      const x = ws[w];
      if (!x || x.shared || !x.branch) { merged.push(w); continue; }
      const r = await git.mergeBranch({ parentPath: into.path, childPath: existsSync(x.path) ? x.path : '', childBranch: x.branch, ...excl(entry) });
      if (r.ok) {
        await git.removeWorktree({ repo: rr(entry).repo, path: x.path, branch: x.branch });
        merged.push(w);
      } else {
        conflicts.push({ ws: w, path: x.path, branch: x.branch, files: r.files || [], error: r.error });
      }
    }
    const reason = conflicts.length
      ? 'Merging the parallel branches back together failed:\n' + conflicts.map(c => `- branch ${c.branch} (folder ${c.path}): ${c.error}`).join('\n') +
        `\nThe branches are kept. Have someone merge them into ${into.path} (git merge <branch>) and resolve the conflicts, then carry on.`
      : '';
    return { merged, conflicts, reason };
  }

  async function cancelTokens(entry, ef) {
    const ids = new Set(ef.tokenIds);
    for (const [eid, emp] of Object.entries(entry.live.employees)) {
      emp.queue = (emp.queue || []).filter(q => !ids.has(q.tokenId));
      if (emp.busy && ids.has(emp.busy)) {
        emp.busy = null;
        // Their step was taken from them (a fan-out stopped by someone else's
        // escalation, a department's work taken back): a failed turn the run
        // was showing for them is settled; its line stays in the history.
        settleFailedTurn(entry, eid);
        dropPermissions(entry, (p) => p.chatId === emp.chatId, 'Your step was cancelled.');
        if (emp.chatId) {
          try { agents.interrupt(emp.chatId); } catch { /* not mid-turn */ }
          sendTo(emp.chatId, cancelMessage(ef.reason || 'the flow moved on'));
        }
        await dequeue(entry, eid);
      }
    }
  }

  async function onFinish(entry, ef) {
    // A finished run shows no failed turn of someone who never handed off again.
    settleFailedTurn(entry);
    dropPermissions(entry, () => true, 'The run has finished.');
    // The team is done; the Director stays to present the result (card 5).
    for (const [eid, emp] of Object.entries(entry.live.employees)) {
      if (eid === MANAGER_ID) { emp.busy = null; continue; }
      if (emp.chatId) { unwatch(entry, emp.chatId); chats.delete(emp.chatId); try { await agents.close(emp.chatId); } catch { /* gone */ } emp.chatId = ''; }
      emp.busy = null; emp.queue = [];
    }
    clearClock(entry);
    notify('finished', summary(entry), `Factory "${st(entry).snapshot.name}" is done: ${ef.summary}`);
    if (rr(entry).mergeMode === 'auto' && rr(entry).mergeAttempts < 2) await doMerge(entry, { auto: true });
    else await present(entry, { state: 'ask' });
  }

  // ─── The result: present, merge, keep, discard, undo ───

  async function diffOf(entry) {
    try {
      await git.commitAll(rr(entry).worktree, 'factory: final', excl(entry));
      return await git.diffSummary(rr(entry).worktree, rr(entry).baseCommit);
    } catch { return { stat: '', files: [], added: 0, removed: 0 }; }
  }

  /** The card in the Director's chat: what was done, and the buttons. */
  async function present(entry, { state, error = '', diff = null } = {}) {
    const d = diff || await diffOf(entry);
    const card = {
      kind: 'factory-result', runId: st(entry).id, state, error,
      factory: st(entry).snapshot.name, task: st(entry).task,
      summary: st(entry).outcome?.summary || '',
      branch: rr(entry).branch, parentBranch: rr(entry).parentBranch,
      commit: rr(entry).result.commit || '',
      auto: rr(entry).mergeMode === 'auto',
      diff: { added: d.added, removed: d.removed, count: d.files.length, files: d.files.slice(0, 40) },
      // Review findings not dealt with: nits, and anything the Director let through.
      followUps: Engine.ledgerOf(st(entry)).items.filter(i => i.status === 'open' || i.status === 'claimed').map(i => ({ id: i.id, text: i.text, where: i.where, blocking: i.blocking })),
      // What it took: measured from the run's own chats.
      usage: (() => { const u = usageOf(rr(entry)); return { costUsd: u.costUsd, turns: u.turns, chats: u.chats, activeMs: u.activeMs, handoffs: st(entry).handoffs }; })(),
    };
    const chatId = entry.live.employees[MANAGER_ID]?.chatId;
    if (!chatId || !agents.addCard) return;
    const old = rr(entry).result.card;
    if (old && agents.patchCard) {
      const r = agents.patchCard(chatId, old, card);
      if (r && r.ok !== false) return;
    }
    const r = agents.addCard(chatId, card);
    if (r && r.ok && r.entryId) commit(entry, { type: 'card', entryId: r.entryId });
  }

  function commitMessage(entry) {
    const s = st(entry);
    const summary = String(s.outcome?.summary || '').trim();
    const subject = shortSubject(summary) || shortSubject(s.task) || `Factory ${s.snapshot.name}`;
    return `${subject}\n\n${summary || s.task}\n\nMade by the Crundi factory "${s.snapshot.name}" (run ${s.id}).`;
  }

  /** Remove the run's worktrees (and branches unless kept) and its preview services. */
  async function cleanup(entry, { keepBranch = false } = {}) {
    const r = rr(entry);
    if (services && r.root) {
      try { for (const key of services.under(r.root)) await services.remove(key); } catch { /* best effort */ }
    }
    for (const [id, w] of Object.entries(r.ws)) {
      if (id === 'main' || w.shared || !w.path) continue;
      try { await git.removeWorktree({ repo: r.repo, path: w.path, branch: w.branch, deleteBranch: true }); } catch { /* gone */ }
    }
    try { await git.removeWorktree({ repo: r.repo, path: r.worktree, branch: r.branch, deleteBranch: !keepBranch }); } catch { /* gone */ }
    // The run's own folder, now empty (rmdir refuses one that is not).
    if (r.root) { try { rmdirSync(r.root); } catch { /* not empty, or gone */ } }
  }

  /**
   * Squash the run onto its parent branch. On a conflict the Director is sent
   * back to bring the parent in and resolve it (automatic mode tries that
   * twice before asking the person); if the person's checkout is in the way,
   * the card says so and Merge can be pressed again.
   */
  async function doMerge(entry, { auto = false } = {}) {
    const diff = await diffOf(entry);
    const r = rr(entry);
    const res = await git.squashMerge({ repo: r.repo, parentBranch: r.parentBranch, branch: r.branch, message: commitMessage(entry) });
    if (res.ok) {
      await cleanup(entry);
      commit(entry, { type: 'merged', commit: res.commit, before: res.before, after: res.after, message: commitMessage(entry) });
      await present(entry, { state: 'merged', diff });
      await endTeam(entry, { gently: true });
      notify('merged', summary(entry), `Factory "${st(entry).snapshot.name}" was merged into ${r.parentBranch}${auto ? ' automatically' : ''} (${res.commit.slice(0, 7)}).`);
      return { ok: true, run: summary(entry) };
    }
    if (res.conflict) {
      const reason = `Merging the result into ${r.parentBranch} conflicts in ${res.files.join(', ') || 'some files'}: ${r.parentBranch} has moved on. In ${r.worktree}, merge ${r.parentBranch} into your branch (git merge ${r.parentBranch}), resolve the conflicts or have your team do it, then finish again.`;
      if (auto && r.mergeAttempts >= 1) {
        await present(entry, { state: 'ask', error: res.error + ' Automatic merging gave up; choose what to do.', diff });
        return { ok: false, error: res.error };
      }
      // Ask mode: the Director needs git to do this, which it is otherwise told not to touch.
      commit(entry, { type: 'reopen', reason, asMessage: false, auto });
      await present(entry, { state: 'conflict', error: res.error, diff });
      await drain(entry);
      return { ok: false, conflict: true, error: res.error };
    }
    await present(entry, { state: 'ask', error: res.error, diff });
    return { ok: false, blocked: !!res.blocked, empty: !!res.empty, error: res.error };
  }

  /**
   * The person's choice on the result card.
   * @param {'merge'|'changes'|'keep'|'discard'|'undo'} action
   */
  async function finishAction(runId, action, { note = '' } = {}) {
    const entry = runs.get(runId);
    if (!entry) return { ok: false, error: 'Run not found.' };
    return locked(entry, async () => {
      const s = st(entry), r = rr(entry);
      if (action === 'undo') {
        if (r.result.how !== 'merged') return { ok: false, error: 'Only a merged result can be undone.' };
        const { before, after } = r.result;
        const u = await git.undoMerge({ repo: r.repo, parentBranch: r.parentBranch, before, after, restoreBranch: r.branch });
        if (!u.ok) return { ok: false, error: u.error };
        commit(entry, { type: 'undone' });
        // The worktree went with the merge: what was merged says what the card's work is.
        const diff = await git.diffSummary(r.repo, before, after).catch(() => null);
        await present(entry, { state: 'undone', diff });
        return { ok: true, run: summary(entry) };
      }
      if (s.status !== 'finishing') return { ok: false, error: `The run is ${s.status}; there is no result waiting for a decision.` };
      if (action === 'merge') return doMerge(entry, { auto: false });
      if (action === 'changes') {
        const text = String(note || '').trim();
        if (!text) return { ok: false, error: 'Say what should change.' };
        commit(entry, { type: 'reopen', reason: `The person looked at the result and asked for changes: ${text.slice(0, 5000)}` });
        await present(entry, { state: 'changes', error: '' });
        startClock(entry);
        await drain(entry);
        return { ok: true, run: summary(entry) };
      }
      if (action === 'keep') {
        const diff = await diffOf(entry);
        await cleanup(entry, { keepBranch: true });
        commit(entry, { type: 'kept' });
        await present(entry, { state: 'kept', diff });
        await endTeam(entry, { gently: true });
        return { ok: true, run: summary(entry) };
      }
      if (action === 'discard') {
        const diff = await diffOf(entry);
        await cleanup(entry, { keepBranch: false });
        commit(entry, { type: 'discarded' });
        await present(entry, { state: 'discarded', diff });
        await endTeam(entry, { gently: true });
        return { ok: true, run: summary(entry) };
      }
      return { ok: false, error: `Unknown action "${action}".` };
    });
  }

  /** The full diff of a run, for the person to read before deciding. */
  async function runDiff(runId) {
    const entry = runs.get(runId);
    if (!entry) return { ok: false, error: 'Run not found.' };
    const r = rr(entry);
    if (!r.worktree || !existsSync(r.worktree)) return { ok: false, error: 'The run\'s worktree is gone.' };
    const d = await git.fullDiff(r.worktree, r.baseCommit);
    return { ok: true, ...d };
  }

  async function dequeue(entry, employeeId) {
    const emp = entry.live.employees[employeeId];
    if (emp && !emp.busy && !emp.queue.length) { await releaseSeats(entry); return; }
    if (!emp || emp.busy || !emp.queue.length) return;
    const next = emp.queue.shift();
    await activate(entry, next);
  }

  async function escalateToken(entry, tokenId, reason, fromEmployee) {
    const dry = Engine.escalate(st(entry), tokenId, reason);
    if (!dry.ok) { entry.live.error = dry.error; writeCache(entry); return; }
    if (fromEmployee) {
      const emp = entry.live.employees[fromEmployee];
      if (emp && emp.busy === tokenId) emp.busy = null;
    }
    commit(entry, { type: 'escalate', tokenId, reason });
    // The step was taken from that person: the failed turn the run was showing for them is settled (its line stays in the history).
    if (fromEmployee) settleFailedTurn(entry, fromEmployee);
    await drain(entry);
    if (fromEmployee) await dequeue(entry, fromEmployee);
  }

  // ─── Permissions: employees ask, the Director decides ───

  function answer(item, allow, message) {
    // A secret request (askSecret) is waited on by its secret_run call, not by a CLI.
    if (item.resolve) { item.resolve({ allow, message: message || '', by: item.decidedBy || 'crundi' }); return true; }
    let r;
    try { r = agents.respond(item.chatId, { requestId: item.requestId, behavior: allow ? 'allow' : 'deny', message }); }
    catch (err) { r = { ok: false, error: err.message }; }
    return r && r.ok !== false;
  }

  function decided(entry, item, decision, by, extra = {}) {
    commit(entry, { type: 'perm-decided', id: item.id, employee: item.employee, toolName: item.toolName, input: item.input, decision, by, ...(item.kind ? { kind: item.kind } : {}), ...extra });
  }

  /** Remove requests in flight; if a reason is given, the employees are told no. */
  function dropPermissions(entry, pred, reason) {
    const keep = [];
    for (const p of entry.live.permissions) {
      if (!pred(p)) { keep.push(p); continue; }
      // A secret request has a caller waiting on it, so it is always answered.
      if (reason || p.resolve) answer(p, false, denyMessage(reason || 'the chat that asked has ended', 'Crundi'));
      decided(entry, p, 'dropped', 'crundi', { reason });
    }
    entry.live.permissions = keep;
  }

  function clipInput(input) {
    const out = {};
    for (const [k, v] of Object.entries(input || {})) out[k] = typeof v === 'string' && v.length > 4000 ? v.slice(0, 4000) + '…' : v;
    return out;
  }

  /** From claude-ui: an employee wants to do something its mode does not allow. */
  function onPermissionRequest(req) {
    const info = chatInfo(req.sessionId);
    const entry = info && runs.get(info.runId);
    if (!entry) {
      try { agents.respond(req.sessionId, { requestId: req.requestId, behavior: 'deny', message: 'This chat is not part of a running factory.' }); } catch { /* gone */ }
      return;
    }
    return locked(entry, async () => {
      const roster = st(entry).snapshot.roster.find(r => r.id === info.employeeId);
      const item = {
        id: 'p' + (rr(entry).perms.seq + 1),
        chatId: req.sessionId, employeeId: info.employeeId, employee: roster?.name || info.employeeId,
        requestId: req.requestId, toolName: req.toolName, displayName: req.displayName,
        description: String(req.description || '').slice(0, 1000),
        input: clipInput(req.input), at: now(), sent: false,
      };
      commit(entry, { type: 'perm-asked', id: item.id, employeeId: item.employeeId, employee: item.employee, toolName: item.toolName, input: item.input });
      if (!UNFINISHED.has(st(entry).status) || st(entry).status === 'crashed') {
        answer(item, false, denyMessage(`the run is ${st(entry).status}`, 'Crundi'));
        decided(entry, item, 'denied', 'crundi', { reason: 'run not active' });
        return;
      }
      const why = hardDeny({ toolName: req.toolName, input: req.input }, { writableRoots: [rr(entry).root, runDir(st(entry).id)] });
      if (why) {
        answer(item, false, denyMessage(why, 'Crundi'));
        decided(entry, item, 'denied', 'deny-list', { reason: why });
        return;
      }
      const rule = rulesFor(rr(entry).rules, info.employeeId).find(r => ruleMatches(r, { toolName: req.toolName, input: req.input }));
      if (rule) {
        answer(item, true);
        decided(entry, item, 'allowed', 'rule', { rule });
        return;
      }
      entry.live.permissions.push(item);
      writeCache(entry);
      scheduleDelivery(entry);
    });
  }

  /** The Director's own permission requests, waiting in its chat for the person: [{ requestId, tool, summary }]. */
  function ownPermissions(entry) {
    const chatId = entry.live.employees[MANAGER_ID]?.chatId;
    if (!chatId || typeof agents.pendingFor !== 'function') return [];
    try { return agents.pendingFor(chatId) || []; } catch { return []; }
  }

  /** Is this factory's Gatekeeper on? It answers first; the Director gets what it passes on. */
  const gatekeeperOn = (entry) => !!st(entry).snapshot.settings.gatekeeper?.enabled;

  /**
   * Requests are batched briefly, then sent in one message: to the Gatekeeper
   * when the factory has one (unless it already passed them on), else to the
   * Director.
   */
  function scheduleDelivery(entry) {
    if (entry.timers.perm) return;
    entry.timers.perm = setTimeout(() => {
      entry.timers.perm = null;
      locked(entry, async () => {
        const items = entry.live.permissions.filter(p => !p.sent);
        if (!items.length) return;
        const toGate = gatekeeperOn(entry) ? items.filter(p => !p.escalated) : [];
        const toManager = items.filter(p => !toGate.includes(p));
        if (toGate.length) {
          const g = await ensureSession(entry, GATEKEEPER_ID);
          if (g.ok) {
            const sent = sendTo(g.chatId, batchMessage(toGate, { gatekeeper: true }));
            if (!sent || sent.ok !== false) for (const p of toGate) p.sent = true;
          } else {
            for (const p of toGate) { p.escalated = true; toManager.push(p); }
          }
        }
        // Each request goes to the nearest manager of whoever asked (the
        // Director when there are no departments), and up from there when
        // that manager passes it on or cannot be reached.
        const byDecider = new Map();
        for (const p of toManager) {
          if (!p.decider) p.decider = managerOfPerson(entry, p.employeeId);
          if (!byDecider.has(p.decider)) byDecider.set(p.decider, []);
          byDecider.get(p.decider).push(p);
        }
        let again = false;
        for (const [decider, list] of byDecider) {
          const m = await ensureSession(entry, decider);
          if (!m.ok && decider !== MANAGER_ID) {
            const up = managerOfPerson(entry, decider);
            for (const p of list) { p.decider = up; p.passedBy = nameOf(entry, decider); p.passNote = 'not reachable in this run'; }
            again = true;
            continue;
          }
          if (!m.ok) { dropPermissions(entry, (p) => list.includes(p), `the Director is unavailable (${m.error})`); continue; }
          const top = decider === MANAGER_ID;
          const sent = sendTo(m.chatId, batchMessage(list, { bypass: top && rr(entry).managerMode === 'bypass', escalated: gatekeeperOn(entry), rulesAllowed: top ? st(entry).snapshot.settings.managerRules : false, passUp: top ? '' : nameOf(entry, managerOfPerson(entry, decider)) }));
          if (sent && sent.ok === false) { again = true; continue; }
          for (const p of list) p.sent = true;
        }
        if (again) scheduleDelivery(entry);
        writeCache(entry);
      });
    }, permissionBatchMs);
    entry.timers.perm.unref?.();
  }

  /**
   * factory_permission, from the Director's chat (or the Gatekeeper's).
   * decisions: [{ id, allow, reason, rule?, escalate? }]; the Director may also
   * grant standing rules up front (rules) and set the policy the Gatekeeper
   * follows (policy), when the factory lets it set rules.
   */
  async function answerPermissions(chatId, decisions, { rules = [], policy } = {}) {
    const info = chatInfo(chatId);
    if (!info) return { ok: false, error: 'This chat is not part of a factory run.' };
    const isGate = info.employeeId === GATEKEEPER_ID;
    const entry = runs.get(info.runId);
    if (!entry) return { ok: false, error: 'That factory run no longer exists.' };
    // The Director answers for everyone; a manager answers its own department's requests.
    const isTop = info.employeeId === MANAGER_ID;
    if (!isTop && !isGate && !isManagerPerson(entry, info.employeeId)) return { ok: false, error: 'Only the Director or a manager answers permission requests.' };
    const myName = isTop ? 'The Director' : nameOf(entry, info.employeeId);
    if (!isTop && !isGate && ((Array.isArray(rules) ? rules.length : rules) || policy != null)) return { ok: false, error: 'Standing rules and the policy are the Director\'s. Answer the requests sent to you one by one (decisions), or pass one up with { id, escalate: true, reason }.' };
    const list = Array.isArray(decisions) ? decisions : [];
    const pre = Array.isArray(rules) ? rules : rules ? [rules] : [];
    if (!list.length && !pre.length && policy == null) return { ok: false, error: 'Give decisions: a list of { id, allow, reason }' + (isGate ? '.' : ', or rules to grant up front, or a policy.') };
    return locked(entry, async () => {
      const shut = notAnswering(entry);
      if (shut) return { ok: false, error: shut };
      const mayRule = isTop && st(entry).snapshot.settings.managerRules !== false;
      const results = [];
      const errors = [];
      const newRules = [];
      let passedUp = false;
      const roster = st(entry).snapshot.roster;
      const whoOf = (v) => {
        if (v == null || v === '' || v === '*' || String(v).toLowerCase() === 'everyone') return '*';
        const e = roster.find(x => x.id === v || x.name.toLowerCase() === String(v).toLowerCase());
        return e ? e.id : null;
      };
      // Rules are per employee unless granted for everyone.
      const grant = (text, label, who) => {
        if (!mayRule) { errors.push(`${label}: standing rules are turned off for this factory; answer requests one by one`); return false; }
        const c = checkRule(text);
        if (!c.ok) { errors.push(`${label}: ${c.error}`); return false; }
        if (who == null) { errors.push(`${label}: nobody by that name is on the team`); return false; }
        if (!scopedRules(rr(entry).rules).some(x => x.rule === c.rule && x.who === who)) { commit(entry, { type: 'rule', rule: c.rule, who }); newRules.push({ rule: c.rule, who }); }
        return true;
      };
      if (policy != null && !isGate) {
        commit(entry, { type: 'policy', text: String(policy) });
        results.push('Policy saved' + (gatekeeperOn(entry) ? ' and sent to the Gatekeeper.' : '.'));
        const g = entry.live.employees[GATEKEEPER_ID];
        if (g && g.chatId) sendTo(g.chatId, '[Factory] The Director updated the policy:\n' + String(policy).slice(0, 4000));
      }
      for (const r of pre) {
        const text = typeof r === 'object' && r ? String(r.rule || '') : String(r);
        const who = whoOf(typeof r === 'object' && r ? r.employee : '*');
        if (grant(text, 'rule ' + text, who)) results.push(`Rule granted: ${text} for ${who === '*' ? 'everyone' : roster.find(x => x.id === who)?.name}`);
      }
      for (const d of list) {
        const id = String(d?.id || '');
        const item = entry.live.permissions.find(p => p.id === id);
        if (!item) {
          // The person may have answered it from the run view first (O11).
          const theirs = [...rr(entry).perms.log].reverse().find(x => x.id === id && x.by === 'person');
          errors.push(theirs ? `${id}: already decided by the person (${theirs.decision})` : `${id || '(no id)'}: no such request is waiting`);
          continue;
        }
        const reason = String(d.reason || '').slice(0, 1000);
        if (isGate && (d.escalate === true || d.escalate === 'true')) {
          item.escalated = true; item.sent = false; item.gateNote = reason;
          decided(entry, item, 'escalated', 'gatekeeper', { reason });
          results.push(`${id}: passed to the Director`);
          continue;
        }
        // A manager: only what was sent to it, and it may pass one up.
        if (!isTop && !isGate) {
          if (item.decider !== info.employeeId) { errors.push(`${id}: that request was not sent to you (it is ${nameOf(entry, item.decider || managerOfPerson(entry, item.employeeId))}'s to answer)`); continue; }
          if (d.escalate === true || d.escalate === 'true') {
            const up = managerOfPerson(entry, info.employeeId);
            item.decider = up; item.sent = false; item.passedBy = myName; item.passNote = reason; item.gateNote = reason ? `${myName}: ${reason}` : item.gateNote;
            decided(entry, item, 'escalated', 'manager', { reason, decider: info.employeeId });
            results.push(`${id}: passed up to ${nameOf(entry, up)}`);
            passedUp = true;
            continue;
          }
          if (d.rule) { errors.push(`${id}: standing rules are the Director's; allow or deny this request on its own`); continue; }
        }
        const allow = d.allow === true || d.allow === 'true';
        item.decidedBy = isGate ? 'gatekeeper' : 'manager';
        // A rule never covers a secret: each use is answered on its own.
        if (allow && d.rule && item.kind !== 'secret' && !grant(String(d.rule), id, d.ruleFor ? whoOf(d.ruleFor) : item.employeeId)) continue;
        const delivered = answer(item, allow, allow ? undefined : denyMessage(reason, isGate ? 'The Gatekeeper' : myName));
        entry.live.permissions = entry.live.permissions.filter(p => p !== item);
        decided(entry, item, allow ? 'allowed' : 'denied', isGate ? 'gatekeeper' : 'manager', { reason, ...(allow && d.rule && item.kind !== 'secret' ? { rule: d.rule } : {}), ...(!isTop && !isGate ? { decider: info.employeeId } : {}) });
        results.push(`${id}: ${allow ? 'allowed' : 'denied'}${delivered ? '' : ' (that request was no longer waiting)'}`);
      }
      // A rule just granted answers anything else waiting that it covers.
      if (newRules.length) {
        for (const item of [...entry.live.permissions]) {
          if (item.kind === 'secret') continue;
          const hit = newRules.find(r => (r.who === '*' || r.who === item.employeeId) && ruleMatches(r.rule, item));
          if (!hit) continue;
          const rule = hit.rule;
          answer(item, true);
          entry.live.permissions = entry.live.permissions.filter(p => p !== item);
          decided(entry, item, 'allowed', 'rule', { rule });
          results.push(`${item.id}: allowed by your new rule ${rule}`);
        }
      }
      if (passedUp || entry.live.permissions.some(p => p.escalated && !p.sent)) scheduleDelivery(entry);
      writeCache(entry);
      const left = entry.live.permissions.filter(p => !(isGate && p.escalated) && (isTop || isGate || p.decider === info.employeeId)).map(p => p.id);
      return {
        ok: errors.length === 0 || results.length > 0,
        message: [...results, ...errors.map(e => 'not done: ' + e)].join('\n') + (left.length ? `\nStill waiting: ${left.join(', ')}` : '\nNothing else is waiting.'),
        ...(errors.length && !results.length ? { error: errors.join('\n') } : {}),
      };
    });
  }

  /**
   * The person decides a request that went up to the Director, from the run
   * view (capability 'factory-person-permission', O11). Only a request whose
   * decider is the Director (the top, and past the Gatekeeper when there is
   * one); the first answer wins, the person's or the Director's. scope 'run'
   * also adds the request's rule for this run, as the Director's own rules
   * are (factory-permissions.js ruleForRequest), never for a secret. The
   * Director is told in its chat.
   */
  async function personDecides(runId, id, allow, scope = 'once', note = '') {
    const entry = runs.get(runId);
    if (!entry) return { ok: false, error: 'That factory run no longer exists.' };
    const yes = allow === true;
    const forRun = scope === 'run';
    return locked(entry, async () => {
      const shut = notAnswering(entry);
      if (shut) return { ok: false, error: shut };
      const key = String(id || '');
      // The Director's own request, waiting in its chat: answered there, once.
      if (key.startsWith(OWN_PREFIX)) {
        const requestId = key.slice(OWN_PREFIX.length);
        const chatId = entry.live.employees[MANAGER_ID]?.chatId || '';
        const own = chatId ? ownPermissions(entry).find(x => x.requestId === requestId) : null;
        if (!own) return { ok: false, error: 'That request is no longer waiting.' };
        if (yes && forRun) return { ok: false, error: 'A request of the Director\'s own is answered once: allow it once.' };
        const reason = String(note || '').slice(0, 1000);
        const r = agents.respond(chatId, { requestId, behavior: yes ? 'allow' : 'deny', ...(yes ? {} : { message: reason || 'The person said no.' }) });
        if (r && r.ok === false) return { ok: false, error: r.error || 'That request could not be answered.' };
        writeCache(entry);
        return { ok: true, message: `You ${yes ? 'allowed' : 'denied'} the Director's request to ${own.tool === 'Bash' ? `run \`${own.summary.slice(0, 200)}\`` : `use ${own.tool}`}${yes ? ', once' : ''}.` };
      }
      const item = entry.live.permissions.find(p => p.id === key);
      if (!item) {
        const done = [...rr(entry).perms.log].reverse().find(x => x.id === key && x.decision !== 'escalated');
        return { ok: false, error: done ? `That request is no longer waiting: it was ${done.decision}${done.by === 'person' ? ' by you' : ''}.` : 'That request is no longer waiting.' };
      }
      const decider = item.decider || managerOfPerson(entry, item.employeeId);
      if (decider !== MANAGER_ID) return { ok: false, error: `That request was not sent to the top: it is ${nameOf(entry, decider)}'s to answer.` };
      if (gatekeeperOn(entry) && !item.escalated) return { ok: false, error: 'That request is still with the Gatekeeper.' };
      if (forRun && item.kind === 'secret') return { ok: false, error: 'A secret is answered each time: allow it once.' };
      let rule = '';
      if (yes && forRun) {
        rule = ruleForRequest(item);
        if (!rule) return { ok: false, error: 'No rule fits this request: allow it once.' };
      }
      const reason = String(note || '').slice(0, 1000);
      item.decidedBy = 'person';
      const delivered = answer(item, yes, yes ? undefined : denyMessage(reason || 'the person said no', 'The person'));
      entry.live.permissions = entry.live.permissions.filter(p => p !== item);
      if (rule && !scopedRules(rr(entry).rules).some(x => x.rule === rule && x.who === item.employeeId)) commit(entry, { type: 'rule', rule, who: item.employeeId });
      decided(entry, item, yes ? 'allowed' : 'denied', 'person', { reason, ...(rule ? { rule } : {}) });
      // The rule answers anything else waiting that it covers, as the Director's do.
      const alsoAllowed = [];
      if (rule) {
        for (const other of [...entry.live.permissions]) {
          if (other.kind === 'secret' || other.employeeId !== item.employeeId || !ruleMatches(rule, other)) continue;
          other.decidedBy = 'person';
          answer(other, true);
          entry.live.permissions = entry.live.permissions.filter(p => p !== other);
          decided(entry, other, 'allowed', 'rule', { rule });
          alsoAllowed.push(other.id);
        }
      }
      const what = item.kind === 'secret' ? `${item.employee}'s use of the secret "${String(item.input?.secret || '')}"` : item.toolName === 'Bash' ? `${item.employee}'s \`${String(item.input?.command || '').slice(0, 200)}\`` : `${item.employee}'s request to ${describeRequest(item)}`;
      const words = `You (the person) ${yes ? 'allowed' : 'denied'} ${what}${rule ? ' for this run' : yes ? ', once' : ''}${reason ? `: ${reason}` : ''}.`;
      const dir = entry.live.employees[MANAGER_ID];
      if (dir && dir.chatId) {
        try { sendTo(dir.chatId, `[Factory] ${words} That request (${item.id}) is decided; there is nothing to answer for it.${alsoAllowed.length ? ` The rule also allowed ${alsoAllowed.join(', ')}.` : ''}`); } catch { /* the Director hears it in its status */ }
      }
      writeCache(entry);
      return { ok: true, message: words + (delivered ? '' : ' (that request was no longer waiting)'), ...(rule ? { rule } : {}) };
    });
  }

  /**
   * What the Director's chat waits on the person for (D4): its run's
   * permissions that reached the top and its Ask me questions, as the run
   * view words them. For claude-ui's waitingOn (setFactoryWaits); null for a
   * chat that is not a running factory's Director.
   */
  function waitsForChat(chatId) {
    const info = chatInfo(chatId);
    if (!info || info.employeeId !== MANAGER_ID) return null;
    const entry = runs.get(info.runId);
    if (!entry || !UNFINISHED.has(st(entry).status)) return null;
    const v = viewOf(entry);
    if (!v) return null;
    // The Director's own requests are already this chat's own permission cards.
    return { runId: st(entry).id, items: v.waiting.filter(w => (w.kind === 'permission' && !w.own) || w.kind === 'ask') };
  }

  /**
   * Switch the Director between normal and bypass. Bypass can only be set when
   * a CLI starts, so turning it on relaunches the Director on the same
   * conversation (--resume) under the same chat id; turning it off is live.
   */
  async function setManagerMode(runId, mode) {
    const entry = runs.get(runId);
    if (!entry) return { ok: false, error: 'Run not found.' };
    if (mode !== 'bypass' && mode !== 'normal') return { ok: false, error: 'mode is "normal" or "bypass".' };
    return locked(entry, async () => {
      if (rr(entry).managerMode === mode) return { ok: true, run: summary(entry) };
      const emp = empOf(entry, MANAGER_ID);
      if (mode === 'normal') {
        if (emp.chatId && agents.isAlive(emp.chatId)) {
          const r = agents.setPermissionMode(emp.chatId, 'default');
          if (r && r.ok === false) return { ok: false, error: r.error };
          sendTo(emp.chatId, '[Factory] The person turned bypass permissions off. Your own actions now ask them first. You still decide your team\'s permission requests.');
        }
        commit(entry, { type: 'manager-mode', mode: 'normal' });
        return { ok: true, run: summary(entry) };
      }
      if (emp.chatId && agents.isAlive(emp.chatId) && agents.state(emp.chatId) !== 'idle') {
        return { ok: false, error: 'The Director is in the middle of a turn. Switch to bypass when it has stopped.' };
      }
      const sameId = emp.chatId;
      if (sameId) commit(entry, { type: 'session', employeeId: MANAGER_ID, chatId: sameId, sessionUuid: agents.sessionUuid(sameId) || '' });
      commit(entry, { type: 'manager-mode', mode: 'bypass' });
      const s = await ensureSession(entry, MANAGER_ID, { reuseId: sameId || '' });
      if (!s.ok) { commit(entry, { type: 'manager-mode', mode: 'normal' }); return { ok: false, error: s.error }; }
      if (emp.busy) sendTo(s.chatId, '[Factory] You were relaunched with bypass permissions: the person trusts you. You still owe a handoff for the step above; carry on.');
      return { ok: true, run: summary(entry) };
    });
  }

  // ─── Pause, resume, caps ───

  /**
   * Pause: nobody new is started; what follows is held until resume().
   *
   * mode 'finish' (the default): employees finish the turn they are in and
   * their handoffs are routed. mode 'now': every turn in progress on a step
   * is stopped as well, the Director's too (unless it is the Director pausing:
   * that turn is the one asking); the steps stay theirs and resume() tells
   * them to carry on. resumeOnReset: carry on by itself once the usage
   * window that was full when it paused has reset (watchUsage).
   */
  async function pause(runId, { by = 'person', resetsAt = '', reason = '', mode = 'finish', resumeOnReset = false } = {}) {
    const entry = runs.get(runId);
    if (!entry) return { ok: false, error: 'Run not found.' };
    if (mode !== 'now' && mode !== 'finish') return { ok: false, error: 'mode is "finish" (let current steps finish) or "now" (stop them now).' };
    return locked(entry, async () => {
      if (!['running', 'waiting'].includes(st(entry).status)) return { ok: false, error: `The run is ${st(entry).status}; it cannot be paused.` };
      let windows = [];
      if (resumeOnReset && by !== 'usage') ({ windows, resetsAt } = await resetPoint(entry));
      const stopping = mode === 'now' ? midTurn(entry, by) : [];
      commit(entry, {
        type: 'pause', by, ...(resetsAt ? { resetsAt } : {}), ...(reason ? { reason: String(reason).slice(0, 300) } : {}),
        ...(mode === 'now' ? { mode, stopped: stopping } : {}),
        ...(resumeOnReset && by !== 'usage' ? { resumeOnReset: true, windows } : {}),
      });
      clearClock(entry);
      // Stopped the way the person's Stop button does. The turn ends idle,
      // which onSettled ignores while paused.
      for (const eid of stopping) {
        const chatId = entry.live.employees[eid]?.chatId;
        if (chatId && agents.interrupt) { try { await agents.interrupt(chatId); } catch { /* it may have just ended */ } }
      }
      const later = resumeOnReset && by !== 'usage' ? ` It carries on by itself when the usage window resets${resetsAt ? ` (after ${resetsAt})` : ''}.` : '';
      if (by === 'usage') notify('paused', summary(entry), `Factory "${st(entry).snapshot.name}" paused: usage reached the limit you set.${resetsAt ? ` It carries on by itself after ${resetsAt}.` : ''}`);
      if (by === 'manager') notify('paused', summary(entry), `Factory "${st(entry).snapshot.name}" paused by its Director${reason ? `: ${reason}` : ''}.${later}`);
      return { ok: true, run: summary(entry) };
    });
  }

  /** Who is mid-turn on a step right now (the Director in any turn), for a pause that stops them. */
  function midTurn(entry, by) {
    const out = [];
    for (const [eid, emp] of Object.entries(entry.live.employees)) {
      if (!emp.chatId || !agents.isAlive(emp.chatId)) continue;
      if (eid === MANAGER_ID ? by === 'manager' : !emp.busy) continue;
      let state = '';
      try { state = agents.state(emp.chatId) || ''; } catch { continue; }
      if (state && !RESTING.has(state)) out.push(eid);
    }
    return out;
  }

  /**
   * When a pause that waits for the usage reset may end: the windows over
   * this run's thresholds now and the latest of their resets. With none over,
   * the 5-hour window's next reset; with no reading at all, the next reading
   * under the thresholds.
   */
  async function resetPoint(entry) {
    let u = usageNow;
    if (usageSource) {
      try {
        const fresh = await Promise.race([usageSource(), new Promise(res => { const t = setTimeout(() => res(null), 5000); t.unref?.(); })]);
        if (fresh && fresh.ok !== false) u = usageNow = fresh;
      } catch { /* the last reading will do */ }
    }
    if (!u || u.ok === false) return { windows: [], resetsAt: '' };
    const L = limitsOf(entry);
    const full = [['fiveHour', u.fiveHour], ['week', u.week]].filter(([k, w]) => usageOver(w, k, L));
    if (!full.length) return { windows: [], resetsAt: u.fiveHour?.resetsAt || '' };
    return { windows: full.map(([k]) => k), resetsAt: full.map(([, w]) => w.resetsAt).filter(Boolean).sort().pop() || '' };
  }

  /**
   * Carry on after a pause or a cap (a cap grants another maxHandoffs or
   * maxMinutes). Held steps start; anyone whose turn stopped while the run was
   * held (the usage limit cuts turns short, a pause "now" stops them) or who
   * was told to hold is told to continue.
   */
  async function resume(runId, { reason = '' } = {}) {
    const entry = runs.get(runId);
    if (!entry) return { ok: false, error: 'Run not found.' };
    return locked(entry, async () => {
      const r = rr(entry);
      // A crashed run has no chats and no timers: only recovery brings those back (UAT F207).
      if (st(entry).status === 'crashed') return { ok: false, error: 'This run crashed: use Recover first, then resume it' };
      if (!['running', 'waiting', 'paused'].includes(st(entry).status)) return { ok: false, error: `The run is ${st(entry).status}; there is nothing to resume` };
      if (!r.capHit && !r.paused) return { ok: false, error: 'This run is not paused or held.' };
      const p = r.paused;
      const stopped = new Set(p?.stopped || []);
      const base = reason || (p?.by === 'usage' ? 'the usage limit was reached; it has reset now'
        : p?.by === 'worker' ? 'the PC the Director runs on went offline; it is back now'
        : p?.resumeOnReset ? `${p.by === 'manager' ? 'the Director' : 'the person'} paused the run until the usage window reset; it has reset now`
        : p ? `${p.by === 'manager' ? 'the Director' : 'the person'} paused the run; it is resumed now`
        : 'the run reached a limit; the person let it carry on');
      commit(entry, { type: 'resume' });
      startClock(entry);
      await wakeAfterHold(entry, base, stopped);
      return { ok: true, run: summary(entry) };
    });
  }

  /**
   * The run is no longer held (resumed, or the cap it stopped at was
   * raised): whoever was stopped or told to hold carries on, with `base` as
   * the reason, and steps nobody is working on start. The ids told are returned.
   */
  async function wakeAfterHold(entry, base, stopped = new Set()) {
    const told = new Set();
    for (const [eid, emp] of Object.entries(entry.live.employees)) {
      const held = emp.held || emp.pauseHeld;
      const wasHeld = emp.held ? 'the Director had told you to wait' : emp.pauseHeld ? 'you were told to hold while it was paused' : '';
      emp.held = false; emp.pauseHeld = false;
      const why = stopped.has(eid) ? `${base}. Your turn was stopped by the pause; pick up where you were`
        : held ? `${base}. ${wasHeld[0].toUpperCase() + wasHeld.slice(1)}; you may carry on now` : base;
      if (!emp.chatId || !agents.isAlive(emp.chatId)) continue;
      const idle = agents.state(emp.chatId) === 'idle';
      if (emp.busy && idle) {
        const ef = activationFor(entry, emp.busy);
        if (ef) { await startStep(entry, emp, ef, { recovery: await recoveryFor(entry, eid, ef, why, '') }); told.add(eid); }
      } else if (held && emp.busy) {
        // Still in a turn: the message waits for its next pause.
        sendTo(emp.chatId, `[Factory] The run is resumed: ${why}. Carry on with your step.`);
        told.add(eid);
      } else if (eid === MANAGER_ID && stopped.has(eid)) {
        sendTo(emp.chatId, `[Factory] The run is resumed: ${base}. The pause stopped your turn; carry on where you were.`);
        told.add(eid);
      }
    }
    // Steps nobody is working on: a recovery while paused leaves them for
    // here (their chats ended with the restart), so start them now.
    await startOrphanedSteps(entry, base);
    wakeWaits(entry);
    await drain(entry);
    return told;
  }

  /**
   * Every step waiting on someone who is not working on it (no busy step, not
   * queued, not waiting for a seat) is started, with a continue prompt.
   */
  async function startOrphanedSteps(entry, why) {
    if (isHeld(entry.rec) || !UNFINISHED.has(st(entry).status) || st(entry).status === 'crashed') return;
    for (const t of st(entry).tokens.filter(x => x.status === 'work' || x.status === 'answer')) {
      const who = Engine.personOf(st(entry), t);
      if (!who) continue;
      const emp = empOf(entry, who);
      if (emp.busy === t.id || (emp.queue || []).some(q => q.tokenId === t.id) || entry.live.seats.some(x => x.ef.tokenId === t.id)) continue;
      const ef = activationFor(entry, t.id);
      if (!ef) continue;
      if (emp.busy) { emp.queue.push(ef); continue; }
      await startStep(entry, emp, ef, { recovery: await recoveryFor(entry, who, ef, why, '') });
    }
  }

  /**
   * The time limit counts the run's active time, from its own events, so a
   * restart or a pause does not reset it. Checked when the run starts,
   * resumes or is recovered, and again when the remaining time runs out.
   */
  function startClock(entry) {
    clearClock(entry);
    if (!['running', 'waiting'].includes(st(entry).status) || rr(entry).capHit) return;
    armTick(entry);
    const left = timeLeft(entry.rec, Date.now());
    const fire = () => locked(entry, () => {
      if (!['running', 'waiting'].includes(st(entry).status) || rr(entry).capHit) return;
      if (timeLeft(entry.rec, Date.now()) > 1000) return startClock(entry);
      const limit = rr(entry).time.maxMinutes + rr(entry).capMinutesExtra;
      commit(entry, { type: 'cap', which: 'maxMinutes', limit });
      notify('cap', summary(entry), `Factory "${st(entry).snapshot.name}" has run for ${limit} minutes and is waiting for you.`);
    });
    if (left <= 0) { fire(); return; }
    entry.timers.clock = setTimeout(fire, Math.min(left, 2 ** 31 - 1));
    entry.timers.clock.unref?.();
  }

  function clearClock(entry) { clearTimeout(entry.timers.clock); clearTimeout(entry.timers.tick); }

  // ─── The Director's ticker ───
  //
  // A wake-up, not a task: every N minutes, if the Director is idle and the run
  // is going, it gets one short message so it can look around. Skipped
  // entirely (nothing sent) while the Director is busy, or the run is held.

  const TICK_DEFAULT = 15;   // until the Director sets it, when the factory leaves it open
  function tickOf(entry) {
    const fixed = st(entry).snapshot.settings.tickMinutes || 0;
    return { minutes: fixed || rr(entry).tickMinutes || TICK_DEFAULT, fixed: !!fixed, chosen: !!(fixed || rr(entry).tickMinutes) };
  }

  function armTick(entry) {
    clearTimeout(entry.timers.tick);
    const ms = tickOf(entry).minutes * 60_000 * tickScale;
    entry.timers.tick = setTimeout(() => { fireTick(entry).finally(() => { if (!isHeld(entry.rec) && UNFINISHED.has(st(entry).status) && st(entry).status !== 'crashed' && st(entry).status !== 'finishing') armTick(entry); }); }, ms);
    entry.timers.tick.unref?.();
  }

  async function fireTick(entry) {
    if (isHeld(entry.rec) || !['running', 'waiting'].includes(st(entry).status)) return;
    const m = entry.live.employees[MANAGER_ID];
    if (!m || !m.chatId || !agents.isAlive(m.chatId)) return;
    if (agents.state(m.chatId) !== 'idle') return;   // busy: skip, send nothing
    const t = tickOf(entry);
    sendTo(m.chatId, `[Factory] Tick (every ${t.minutes} min). A wake-up, not a task: glance at the run only if something might be stuck or wrong (factory_status shows it in one block). Almost always nothing needs doing; then answer in a word, or not at all.${t.chosen ? '' : ' You have not set your ticker yet: choose how often you want these with factory_tick.'}`);
  }

  /** factory_tick, from the Director: how often it wants waking, when the factory leaves it open. */
  async function tickFromManager(chatId, minutes) {
    const info = chatInfo(chatId);
    if (!info || info.employeeId !== MANAGER_ID) return { ok: false, error: 'Only the Director of a factory run can do this.' };
    const entry = runs.get(info.runId);
    if (!entry) return { ok: false, error: 'That factory run no longer exists.' };
    const n = Math.round(Number(minutes));
    if (!Number.isFinite(n) || n < 5 || n > 1440) return { ok: false, error: 'minutes is between 5 and 1440 (24 hours).' };
    return locked(entry, async () => {
      if (tickOf(entry).fixed) return { ok: false, error: `The person set your ticker to every ${tickOf(entry).minutes} minutes in this factory; it stays.` };
      commit(entry, { type: 'tick', minutes: n });
      if (!isHeld(entry.rec) && ['running', 'waiting'].includes(st(entry).status)) armTick(entry);
      return { ok: true, message: `Ticker set: a wake-up every ${n} minutes, only when you are idle. It is not a guaranteed timer.` };
    });
  }

  // ─── Usage limit ───

  let usageTimer = null;
  let usageNow = null;   // the last usage reading, for the one-at-a-time rule
  let usageSource = null; // watchUsage's getUsage, to read it when a run starts
  /**
   * Pause running factories when a usage window is full, and carry them on by
   * themselves once it has reset. Polls getUsage (usage.js shape:
   * { fiveHour:{utilization,resetsAt}, week:{…} }); it only asks while a run
   * is going or waiting on the limit.
   */
  /** Paused until a usage window resets: by the usage limit, or by someone who asked for it (resumeOnReset). */
  function waitsForReset(e) {
    const p = rr(e).paused;
    return !!p && (p.by === 'usage' || !!p.resumeOnReset) && st(e).status === 'paused';
  }

  function watchUsage(getUsage, { tickMs = 60_000 } = {}) {
    usageSource = getUsage;
    const tick = async () => {
      const relevant = [...runs.values()].filter(e => ['running', 'waiting'].includes(st(e).status) || waitsForReset(e));
      if (!relevant.length) return;
      let u;
      try { u = await getUsage(); } catch { return; }
      if (!u || u.ok === false) return;
      usageNow = u;
      for (const e of relevant) {
        // Each run's own thresholds: the person may keep headroom for themselves.
        const L = limitsOf(e);
        const full = [['fiveHour', u.fiveHour], ['week', u.week]].filter(([k, w]) => usageOver(w, k, L)).map(([, w]) => w);
        const resetsAt = full.map(w => w.resetsAt).filter(Boolean).sort().pop() || '';
        if (!full.length) await locked(e, () => releaseSeats(e));   // the one-at-a-time rule may have lifted
        // Paused to wait for the reset with no usage reading at the time (no
        // source yet, or it failed): this first reading says which reset to
        // wait for, the full windows' or else the 5-hour window's. Until then
        // nothing is known, so it does not resume on this reading.
        const p = rr(e).paused;
        if (p && p.resumeOnReset && p.by !== 'usage' && !p.resetsAt && waitsForReset(e)) {
          const at = full.length ? resetsAt : (u.fiveHour?.resetsAt || '');
          const windows = [['fiveHour', u.fiveHour], ['week', u.week]].filter(([, w]) => w && full.includes(w)).map(([k]) => k);
          if (at) {
            await locked(e, () => { if (rr(e).paused && !rr(e).paused.resetsAt) commit(e, { type: 'pause-until', resetsAt: at, windows }); });
            continue;
          }
        }
        if (full.length && !rr(e).paused && ['running', 'waiting'].includes(st(e).status)) {
          await pause(st(e).id, { by: 'usage', resetsAt });
        } else if (!full.length && waitsForReset(e)) {
          // Past the reset recorded when it paused, and nothing over the line;
          // or, paused by the limit with a resume condition, far enough behind
          // pace (usageResumable) to carry on before the reset.
          const at = Date.parse(rr(e).paused.resetsAt || '');
          const byUsage = rr(e).paused.by === 'usage';
          const early = Number.isFinite(at) && Date.now() < at;
          if (early && !(byUsage && usageResumable(u, L))) continue;
          const res = early
            ? await resume(st(e).id, { reason: `usage is back ${L.paceResumeBehind} points behind pace, the condition the person set for carrying on before the reset` })
            : await resume(st(e).id);
          if (res.ok) notify('resumed', summary(e), early ? `Factory "${st(e).snapshot.name}" carries on: usage is ${L.paceResumeBehind} points behind pace.` : `Factory "${st(e).snapshot.name}" carries on: the usage ${byUsage ? 'limit' : 'window'} has reset.`);
        }
      }
    };
    clearInterval(usageTimer);
    usageTimer = setInterval(tick, tickMs);
    usageTimer.unref?.();
    return { tick, stop: () => clearInterval(usageTimer) };
  }

  // ─── Recovery ───

  /** Rebuild the activation a waiting token stands for. */
  function activationFor(entry, tokenId) {
    const t = st(entry).tokens.find(x => x.id === tokenId);
    if (!t || (t.status !== 'work' && t.status !== 'answer')) return null;
    return {
      type: 'activate', tokenId: t.id, nodeId: t.nodeId,
      employeeId: Engine.personOf(st(entry), t),
      mode: t.delegate ? 'delegate' : t.status, ws: t.ws,
      // A manager woken by a branch's return is told that return again: it
      // is on its seat until its next handoff, so it is never lost and never
      // told as a second one.
      // A step in a branch is given again as it was given (its manager's
      // message with it), also when the restart came before it was delivered.
      context: t.status === 'work' && t.woke ? Engine.wokeContext(t.woke)   // its notes are kept with it
        : t.told ? t.told
        : { from: null, summary: '', message: t.delegate ? t.delegate.task : '', notes: [], escalation: '' },
    };
  }

  async function recoveryFor(entry, employeeId, ef, reason, note) {
    const last = [...st(entry).history].reverse().find(h => h.type === 'handoff' && h.by === employeeId);
    const ws = wsPath(entry, ef.ws);
    let w = { status: '', diffStat: '' };
    try { if (ws && existsSync(ws)) w = await git.workSummary(ws, rr(entry).baseCommit); } catch { /* best effort */ }
    return { reason, lastAction: last ? last.summary : '', status: w.status, diffStat: w.diffStat, note };
  }

  /**
   * Pick a crashed run up again. Unfinished effects are completed (each is
   * safe to repeat), the Director is relaunched on its chat and conversation
   * and given an overview, and everyone who was mid-step gets a continue
   * prompt: why it stopped, their last handoff, the worktree now, the note.
   */
  async function recover(runId, { note = '' } = {}) {
    const entry = runs.get(runId);
    if (!entry) return { ok: false, error: 'Run not found.' };
    return locked(entry, () => recoverLocked(entry, note));
  }

  async function recoverLocked(entry, note) {
    if (st(entry).status !== 'crashed') return { ok: false, error: `The run is ${st(entry).status}, not crashed.` };
    const r = rr(entry);
    if (!r.worktree || !existsSync(r.worktree)) return { ok: false, error: 'The run\'s worktree is gone, so it cannot be recovered. Stop the run instead.' };
    const reason = r.crash?.reason || 'it was interrupted';
    const from = r.crash?.from || 'running';
    const text = String(note || '').slice(0, 5000).trim();
    const dropped = r.perms.outstanding.map(p => `${p.employee} wanted ${p.toolName} ${JSON.stringify(p.input).slice(0, 160)}`);

    for (const emp of Object.values(entry.live.employees)) {
      if (emp.chatId) { unwatch(entry, emp.chatId); chats.delete(emp.chatId); }
      emp.chatId = ''; emp.busy = null; emp.queue = []; emp.nudged = false; emp.workerHeld = null;
    }
    entry.live.permissions = [];
    entry.live.seats = [];   // rebuilt below from the tokens
    settleFailedTurn(entry);   // every step is picked up again
    entry.live.error = '';
    entry.skills = null;   // skills may have been installed since
    const missingWs = Object.entries(r.ws).filter(([id, w]) => id !== 'main' && w.path && !existsSync(w.path)).map(([id]) => id);
    const skillExcludes = git.linkProjectSkills && r.repo ? git.linkProjectSkills(r.repo, r.worktree) : [];
    commit(entry, { type: 'recover', reason, note: text, missingWs, skillExcludes });

    const m = await ensureSession(entry, MANAGER_ID);
    if (!m.ok) {
      commit(entry, { type: 'crash', reason });
      return { ok: false, error: `Could not start the Director again: ${m.error}` };
    }

    const roster = new Map(st(entry).snapshot.roster.map(x => [x.id, x.name]));
    const nodes = new Map(st(entry).snapshot.nodes.map(n => [n.id, n]));
    const describe = (t) => {
      const n = nodes.get(t.nodeId);
      if (t.status === 'answer') return { employee: roster.get(t.answerer), what: `was asked "${n?.label || n?.decision?.question || ''}"` };
      if (t.status === 'ask') return { employee: '', what: `the person was asked: ${n?.ask?.prompt || ''}` };
      if (t.status === 'join') return { employee: '', what: `a branch was waiting at "${n?.label || 'Join'}"` };
      if (t.status === 'wait') return { employee: '', what: `the flow is waiting at "${n?.label || 'Wait'}" (it carries on by itself)` };
      if (t.status === 'idle') return { employee: roster.get(Engine.rosterOf(n)), what: 'was waiting for its branches to come back' };
      return { employee: roster.get(Engine.rosterOf(n)), what: n?.label ? `was working on "${n.label}"` : 'was working on their step' };
    };
    let w = { status: '', diffStat: '' };
    try { w = await git.workSummary(r.worktree, r.baseCommit); } catch { /* best effort */ }
    const recent = st(entry).history.filter(h => h.type === 'handoff').slice(-5).map(h => `${roster.get(h.by) || h.by}: ${String(h.summary || '').split('\n')[0].slice(0, 200)}`);
    sendTo(m.chatId, recoveryOverview({
      run: st(entry), reason, tokens: st(entry).tokens.map(describe), recent, dropped,
      status: w.status, diffStat: w.diffStat, note: text, wasFinishing: from === 'finishing',
      departments: Engine.departmentsOnward(st(entry)),
    }));

    // Finish what was half done; activations were dropped and are rebuilt here.
    await drain(entry);
    if (from === 'finishing') await present(entry, { state: 'ask' });
    if (from !== 'finishing') {
      for (const t of st(entry).tokens.filter(x => x.status === 'work' || x.status === 'answer')) {
        const ef = activationFor(entry, t.id);
        if (!ef) continue;
        if (isHeld(entry.rec)) continue;   // resume() picks them up
        const emp = empOf(entry, ef.employeeId);
        if (emp.busy) { emp.queue.push(ef); continue; }
        await startStep(entry, emp, ef, { recovery: await recoveryFor(entry, ef.employeeId, ef, reason, text) });
      }
      for (const a of asksOf(entry.rec)) notify('ask', summary(entry), `Factory "${st(entry).snapshot.name}" asks: ${a.prompt}`);
      armAllWaits(entry);
      startClock(entry);
    }
    collect(entry);
    entry.autoTries = 0;
    notify('recovered', summary(entry), `Factory "${st(entry).snapshot.name}" was recovered.`);
    return { ok: true, run: summary(entry) };
  }

  /**
   * A factory set to recover by itself tries a few times, backing off; if it
   * still cannot, it stays crashed for the person to Recover by hand.
   */
  function scheduleAutoRecover(entry) {
    if (!st(entry).snapshot.settings.autoRecover || st(entry).status !== 'crashed') return;
    if (entry.autoTries >= autoRecoverDelays.length) return;
    clearTimeout(entry.timers.auto);
    const delay = autoRecoverDelays[entry.autoTries];
    entry.timers.auto = setTimeout(() => locked(entry, async () => {
      if (st(entry).status !== 'crashed') return;
      entry.autoTries++;
      const res = await recoverLocked(entry, '(recovered automatically)');
      if (res.ok) return;
      entry.live.error = res.error;
      writeCache(entry);
      if (entry.autoTries < autoRecoverDelays.length) scheduleAutoRecover(entry);
      else notify('crashed', summary(entry), `Factory "${st(entry).snapshot.name}" could not recover by itself (${res.error}). Open it and press Recover.`);
    }), delay);
    entry.timers.auto.unref?.();
  }

  // ─── Reachability collector ───

  /**
   * Stop the sessions of employees the current work can no longer reach.
   *
   * Roots are wherever the flow is (every token). Reachable is what flow
   * edges lead to from there, minus loops closed for good, and NOT onward
   * through the Director unless the Director is the one acting. That boundary
   * is what makes this worth having: Start only leads to the Director, so
   * everything in a valid factory is reachable from the Director, and with the
   * Director always counted nobody would ever be collected. Employees inside
   * the loop being worked (a review loop back to the devs) stay alive;
   * someone only the Director could send work to again is stopped until it does.
   *
   * An employee is needed if any of its nodes is reachable, or it answers a
   * reachable decision. Collected sessions keep their conversation id, and
   * when the flow reaches them again they are resumed with their memory.
   */
  function collect(entry) {
    if (!['running', 'waiting', 'paused'].includes(st(entry).status)) return;
    const f = st(entry).snapshot;
    const s = st(entry);
    const closed = (e) => e.maxRounds > 0 && (s.edgeCounts[e.id] || 0) >= e.maxRounds && (s.exhausted[e.id] || 0) >= 2;
    const g = flowGraph(f, { exclude: closed });
    const managerNode = f.nodes.find(n => n.type === 'manager' && !n.employeeId) || f.nodes.find(n => n.type === 'manager');
    const managerActing = s.tokens.some(t => t.nodeId === managerNode?.id || (t.status === 'answer' && t.answerer === MANAGER_ID));
    const roots = s.tokens.map(t => t.nodeId).filter(Boolean);
    const seen = reachable(g, roots, managerActing ? {} : { stopAt: new Set([managerNode?.id]) });
    const needed = new Set([MANAGER_ID]);
    for (const n of f.nodes) {
      if (!seen.has(n.id)) continue;
      if (n.type === 'employee') needed.add(n.employeeId);
      if (n.type === 'manager' && n.employeeId) needed.add(n.employeeId);
      if (n.type === 'decision' && n.decision.answeredBy) needed.add(n.decision.answeredBy);
    }
    // A manager whose branches are out is waiting on its node: it stays.
    for (const t of s.tokens) { const n = f.nodes.find(x => x.id === t.nodeId); if (n && n.type === 'manager' && n.employeeId) needed.add(n.employeeId); }
    for (const t of s.tokens) if (t.status === 'answer' && t.answerer) needed.add(t.answerer);
    for (const t of s.tokens) if (t.delegate) needed.add(t.delegate.employeeId);
    needed.add(GATEKEEPER_ID);
    for (const [eid, emp] of Object.entries(entry.live.employees)) {
      if (needed.has(eid) || !emp.chatId || emp.busy || (emp.queue || []).length) continue;
      // Still finishing the turn it handed off in: closing it now would cut
      // the turn short (and lose what it cost). A later pass retires it.
      if (agents.state && agents.state(emp.chatId) && agents.state(emp.chatId) !== 'idle') continue;
      if (entry.live.permissions.some(p => p.employeeId === eid)) continue;
      const chatId = emp.chatId;
      const uuid = agents.sessionUuid(chatId) || '';
      unwatch(entry, chatId);
      chats.delete(chatId);
      try { agents.close(chatId); } catch { /* gone */ }
      emp.chatId = '';
      commit(entry, { type: 'retire', employeeId: eid, sessionUuid: uuid });
    }
  }

  // ─── Waits ───
  //
  // A Wait node holds its token until a time passes, a command succeeds or a
  // signal comes, bounded by a time limit. The plan (deadlines, the signal
  // key) is journaled when the wait starts, so a restart re-arms it from the
  // same deadlines. Polls and timers are live state only.

  /** Deadlines for a wait starting now. */
  function waitPlan(ef) {
    const w = ef.wait, t0 = Date.now();
    let deadline = 0;
    if (w.kind === 'time') deadline = t0 + w.minutes * 60_000;
    if (w.kind === 'until') {
      const [h, m] = w.at.split(':').map(Number);
      const d = new Date(t0); d.setHours(h, m, 0, 0);
      if (d.getTime() <= t0) d.setDate(d.getDate() + 1);
      deadline = d.getTime();
    }
    const timeoutAt = w.kind === 'command' || w.kind === 'signal' ? t0 + w.timeout * 60_000 : deadline;
    return {
      kind: w.kind, nodeId: ef.nodeId, ws: ef.ws, startedAt: new Date(t0).toISOString(),
      deadline: deadline ? new Date(deadline).toISOString() : '', timeoutAt: new Date(timeoutAt).toISOString(),
      key: w.kind === 'signal' ? randomBytes(18).toString('base64url') : '',
    };
  }

  function clearWait(entry, tokenId) {
    const w = entry.waits[tokenId];
    if (!w) return;
    clearTimeout(w.timer);
    if (w.child) { try { w.child.kill('SIGKILL'); } catch { /* gone */ } }
    delete entry.waits[tokenId];
  }

  /** Start (or restart) the timers and polls of one wait. */
  function armWait(entry, tokenId) {
    clearWait(entry, tokenId);
    const plan = rr(entry).waits?.[tokenId];
    const t = st(entry).tokens.find(x => x.id === tokenId);
    if (!plan || !t || t.status !== 'wait') return;
    const node = st(entry).snapshot.nodes.find(n => n.id === plan.nodeId);
    const live = entry.waits[tokenId] = { timer: null, child: null, tries: 0, last: '' };
    const at = (iso) => Math.max(0, Date.parse(iso) - Date.now());
    const later = (fn, ms) => { live.timer = setTimeout(fn, Math.min(ms, 2 ** 31 - 1)); live.timer.unref?.(); };
    if (plan.kind === 'time' || plan.kind === 'until') {
      later(() => finishWait(entry, tokenId, 'done', plan.kind === 'time' ? `${node.wait.minutes} min passed` : `it is ${node.wait.at}`), at(plan.deadline));
      return;
    }
    if (plan.kind === 'signal') {
      later(() => finishWait(entry, tokenId, 'timeout', `no signal within ${node.wait.timeout} min`), at(plan.timeoutAt));
      return;
    }
    // A command: run it now and every `every` seconds until it succeeds or time runs out.
    const poll = async () => {
      if (entry.waits[tokenId] !== live) return;
      if (st(entry).tokens.find(x => x.id === tokenId)?.status !== 'wait') { clearWait(entry, tokenId); return; }
      if (isHeld(entry.rec)) { later(poll, 30_000); return; }   // paused: try again later
      const cwd = wsPath(entry, plan.ws);
      const why = hardDeny({ toolName: 'Bash', input: { command: node.wait.command } }, { writableRoots: [rr(entry).root, runDir(st(entry).id)] });
      if (why) { finishWait(entry, tokenId, 'timeout', `the command is not allowed: ${why}`); return; }
      live.tries++;
      const res = await runCheck(node.wait.command, cwd, Math.min(node.wait.every, 300) * 1000, live);
      if (entry.waits[tokenId] !== live) return;
      live.last = res.output;
      if (res.ok) { finishWait(entry, tokenId, 'done', `the command succeeded after ${live.tries} tr${live.tries === 1 ? 'y' : 'ies'}${res.output ? `; it said: ${res.output.slice(-400)}` : ''}`); return; }
      const left = at(plan.timeoutAt);
      if (left <= 0) { finishWait(entry, tokenId, 'timeout', `the command still failed after ${node.wait.timeout} min and ${live.tries} tries${res.output ? `; last output: ${res.output.slice(-400)}` : ''}`); return; }
      later(poll, Math.min(node.wait.every * 1000, left));
    };
    poll();
  }

  /** Run a wait's check command; ok when it exits 0. */
  function runCheck(command, cwd, timeoutMs, live) {
    return new Promise((done) => {
      let out = '';
      let child;
      try { child = spawn('bash', ['-lc', command], { cwd, env: { ...process.env, CI: '1' }, stdio: ['ignore', 'pipe', 'pipe'] }); } catch (err) { done({ ok: false, output: err.message }); return; }
      live.child = child;
      const add = (b) => { out = (out + b.toString()).slice(-4000); };
      child.stdout.on('data', add); child.stderr.on('data', add);
      const kill = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* gone */ } }, timeoutMs);
      child.on('close', (code) => { clearTimeout(kill); live.child = null; done({ ok: code === 0, output: out.trim() }); });
      child.on('error', (err) => { clearTimeout(kill); live.child = null; done({ ok: false, output: err.message }); });
    });
  }

  /** A wait is over: route the token on. */
  function finishWait(entry, tokenId, outcome, detail) {
    return locked(entry, async () => {
      clearWait(entry, tokenId);
      const t = st(entry).tokens.find(x => x.id === tokenId);
      if (!t || t.status !== 'wait' || !UNFINISHED.has(st(entry).status) || st(entry).status === 'crashed') return { ok: false, error: 'That wait is no longer waiting.' };
      if (isHeld(entry.rec)) { const again = () => finishWait(entry, tokenId, outcome, detail); const l = entry.waits[tokenId] = { timer: setTimeout(again, 30_000), child: null, again }; l.timer.unref?.(); return { ok: false, error: 'The run is paused; the wait ends when it resumes.' }; }
      const dry = Engine.waitDone(st(entry), tokenId, outcome, detail);
      if (!dry.ok) return dry;
      commit(entry, { type: 'wait-done', tokenId, outcome, detail: String(detail || '').slice(0, 1000) });
      await drain(entry);
      collect(entry);
      return { ok: true, run: summary(entry) };
    });
  }

  /**
   * The run is no longer held: a wait that came due meanwhile ends now rather
   * than at its next look, and one with no timer gets it back.
   */
  function wakeWaits(entry) {
    for (const t of st(entry).tokens) {
      if (t.status !== 'wait') continue;
      const l = entry.waits[t.id];
      if (!l) armWait(entry, t.id);
      else if (l.again) { clearTimeout(l.timer); l.again().catch(() => {}); }   // behind the lock resume() holds
    }
  }

  /** Re-arm every wait of a run (after a recovery). */
  function armAllWaits(entry) {
    for (const t of st(entry).tokens) if (t.status === 'wait') armWait(entry, t.id);
  }

  /**
   * End a wait from outside: the person (from the panel, any kind) or a
   * signal URL (signal waits, with their key).
   */
  async function endWait(runId, tokenId, { key = null, outcome = 'done', note = '' } = {}) {
    const entry = runs.get(runId);
    if (!entry) return { ok: false, error: 'Run not found.' };
    const plan = rr(entry).waits?.[tokenId];
    if (!plan) return { ok: false, error: 'That wait is no longer waiting.' };
    if (key !== null) {
      const a = Buffer.from(String(key)), b = Buffer.from(plan.key || '');
      if (!plan.key || a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, forbidden: true, error: 'Wrong key.' };
    }
    const shut = notAnswering(entry);
    if (shut) return { ok: false, error: shut };
    const by = key !== null ? 'a signal came' : 'the person ended it';
    return finishWait(entry, tokenId, outcome === 'timeout' ? 'timeout' : 'done', `${by}${note ? `: ${String(note).slice(0, 500)}` : ''}`);
  }

  // ─── Calls from outside ───

  /**
   * factory_handoff, from the chat that called it. Commits the step's files,
   * checks the handoff, writes it to the journal, routes it, and answers the
   * employee: where the work went, or what is missing.
   */
  async function handoff(chatId, payload) {
    const info = chatInfo(chatId);
    if (!info) return { ok: false, error: 'This chat is not part of a factory run, so there is nothing to hand off.' };
    const entry = runs.get(info.runId);
    if (!entry) return { ok: false, error: 'That factory run no longer exists.' };
    return locked(entry, async () => {
      const emp = entry.live.employees[info.employeeId];
      if (!UNFINISHED.has(st(entry).status) || st(entry).status === 'crashed') return { ok: false, error: `The run is ${st(entry).status}; nothing is waiting on you.` };
      // The Director may be asked several things (answers from parallel
      // branches); the one it is on is emp.busy, else the oldest waiting.
      let tokenId = emp && emp.busy;
      if (!tokenId) tokenId = Engine.tokensFor(st(entry), info.employeeId)[0]?.id;
      // A manager waiting for its branches: it may still send another one out.
      if (!tokenId) tokenId = st(entry).tokens.find(t => t.status === 'idle' && Engine.personOf(st(entry), t) === info.employeeId)?.id;
      if (!tokenId) return { ok: false, error: 'Nothing is waiting on you right now. Stop here and wait.' };
      const tok = st(entry).tokens.find(t => t.id === tokenId);
      const node = st(entry).snapshot.nodes.find(n => n.id === tok?.nodeId);
      // Working in a branch: the run's main worktree must not have changed
      // (it was committed when the branches were made). Edits that landed
      // there by mistake would be merged as if they were someone else's.
      // Not while someone else is at work in the main worktree itself (a
      // manager woken while its branches are out, a job the Director handed
      // out): then what is there is theirs, and nobody else is to be blamed
      // for it, let alone told to undo it.
      const here = wsPath(entry, tok?.ws);
      const mainInUse = st(entry).tokens.some(t => t.id !== tokenId && wsPath(entry, t.ws) === rr(entry).worktree && (t.status === 'work' || t.status === 'answer' || t.status === 'delegated'));
      if (tok && here !== rr(entry).worktree && !payload?.escalate && !mainInUse) {
        const stray = await git.git(['status', '--porcelain'], rr(entry).worktree);
        const files = stray.stdout.split('\n').map(l => l.slice(3).trim()).filter(f => f && !f.startsWith('.claude/skills') && !f.startsWith('.mcp.json'));
        if (files.length) {
          return { ok: false, error: `You changed files in the run's main worktree (${rr(entry).worktree}): ${files.slice(0, 8).join(', ')}${files.length > 8 ? '…' : ''}. Your workspace for this step is ${here}. Move those changes into your workspace, undo them in the main worktree (git -C ${rr(entry).worktree} checkout -- <file>, or delete new files), then hand off again.` };
        }
      }
      // On a PC: its work comes into the run's worktree first, so the handoff
      // (and a join after it) never passes part-built work.
      let pulled = null;
      if (workersApi && emp?.where && emp.chatId === chatId) {
        const got = await bringBack(entry, chatId, tok?.ws, emp.pcBase, emp);
        if (!got.ok && !payload?.escalate) {
          return { ok: false, error: `Your work on the PC ${pcName(emp.where)} could not be brought back to the server, so the handoff was not accepted: ${got.error}. Keep your work in your folder and call factory_handoff again; if it keeps failing, escalate with this reason.` };
        }
        if (!got.ok) entry.live.error = `Could not bring back ${nameOf(entry, info.employeeId)}'s work from ${pcName(emp.where)}: ${got.error}`;
        else { if (got.head) emp.pcBase = got.head; pulled = got; }
      }
      const subject = shortSubject(payload?.summary || payload?.escalate || '');
      const c = await git.commitAll(wsPath(entry, tok?.ws), `factory: ${node?.label || node?.type || 'step'}${subject ? ' — ' + subject : ''}`, excl(entry));
      if (pulled && c.ok) broughtBack(emp, chatId, pulled);
      const caps = { maxHandoffs: st(entry).snapshot.settings.caps.maxHandoffs + rr(entry).capExtra };
      const dry = Engine.handoff(st(entry), tokenId, payload, { treeHash: c.ok ? c.tree : '', caps });
      if (!dry.ok) return { ok: false, error: dry.error };
      // Which skills this person loaded during the step (shown on the live graph).
      let skills = [];
      if (emp?.chatId && agents.skillsUsed) {
        try {
          const all = agents.skillsUsed(emp.chatId) || [];
          skills = [...new Set(all.slice(emp.skillsSeen || 0))];
          emp.skillsSeen = all.length;
        } catch { skills = []; }
      }
      commit(entry, {
        type: 'handoff', tokenId, payload, treeHash: c.ok ? c.tree : '', by: info.employeeId,
        commit: c.ok ? c.head : '', sessionUuid: emp?.chatId ? agents.sessionUuid(emp.chatId) || '' : '',
        ...(skills.length ? { skills } : {}),
      });
      if (emp && emp.busy === tokenId) emp.busy = null;
      // The failed turn the run was showing for this person is behind them.
      settleFailedTurn(entry, info.employeeId);
      if (emp && emp.workerHeld && !emp.busy) emp.workerHeld = null;   // it handed off, so its PC was there after all
      let where = describeWhere(entry, dry.effects, info.employeeId);
      // Back at its manager while that manager is busy: say so, rather than nothing.
      if (!where && tok?.branch && !dry.run.tokens.some(t => t.id === tokenId) && info.employeeId !== MANAGER_ID) {
        const home = st(entry).snapshot.nodes.find(n => n.id === tok.branch.home);
        where = `${nameOf(entry, rosterOfNode(home))} reads it when its turn comes`;
      }
      await drain(entry);
      await dequeue(entry, info.employeeId);
      // A manager's Finish goes to its own manager; a manager whose branches are out waits.
      if (payload?.finish && info.employeeId !== MANAGER_ID) {
        // Onward (phase 7a): its Finish led to a step of its manager's branch.
        const done = (dry.run.history || []).slice(-8).reverse().find(h => h.type === 'dept-finish');
        if (done && rosterOfNode(st(entry).snapshot.nodes.find(n => n.id === done.nodeId)) === info.employeeId) {
          const to = st(entry).snapshot.nodes.find(n => n.id === done.to);
          return { ok: true, message: `Finished: your report goes on to ${to ? (to.label || nameOf(entry, rosterOfNode(to))) : 'the next step'}${where ? ' (' + where + ')' : ''}; the branch carries on from there back to ${nameOf(entry, managerOfPerson(entry, info.employeeId))}. If it is sent back to you, that is your department's next round. Your part is over for now. Stop here and wait; do not reply at length.` };
        }
        return { ok: true, message: `Finished: your summary goes to ${nameOf(entry, managerOfPerson(entry, info.employeeId))}${where ? ' (' + where + ')' : ', who reads it when its turn comes'}. Your part is over. Stop here and wait; do not reply at length.` };
      }
      if (dry.run.tokens.some(t => t.id === tokenId && t.status === 'idle')) {
        return { ok: true, message: `Handed off${where ? ': ' + where : ''}. You are now waiting for your branches: you are woken when one comes back. Stop here and wait; do not reply at length.` };
      }
      if (payload?.finish) {
        return {
          ok: true,
          message: [
            'The run is finished. A card with the diff and the Merge / Request changes / Keep / Discard buttons is now in this chat for the person.',
            'Present the result to them here: what was done and why, what changed, and anything they should check.',
            `If it is something to look at (a page, an app), let them see it: start it from ${rr(entry).worktree} as a Crundi service (register_service with that folder as cwd, then start_service) on a free high port (4000-9999, never 8888), and show screenshots with show_image. Crundi removes that service when the run ends.`,
            'Do not merge or commit yourself: the person decides on the card.',
          ].join('\n'),
        };
      }
      return { ok: true, message: `Handed off${where ? ': ' + where : ''}. Your step is over. Stop here and wait; do not reply at length.` };
    });
  }

  function describeWhere(entry, effects, self = '') {
    const roster = new Map(st(entry).snapshot.roster.map(r => [r.id, r.name]));
    const parts = [];
    for (const e of effects) {
      if (e.type === 'activate' && self && e.employeeId === self && e.context && e.context.returned) parts.push(`the next return ("${e.context.returned.name}") comes to you now`);
      else if (e.type === 'activate') parts.push(e.mode === 'answer' ? `${roster.get(e.employeeId)} is asked to decide` : `${roster.get(e.employeeId)} takes over`);
      if (e.type === 'ask') parts.push('the person is asked');
      if (e.type === 'wait') parts.push(`the flow waits at "${st(entry).snapshot.nodes.find(n => n.id === e.nodeId)?.label || 'Wait'}" and then carries on`);
      if (e.type === 'cap') parts.push('the run has reached its handoff limit and waits for the person');
    }
    if (!parts.length && st(entry).tokens.some(t => t.status === 'join')) parts.push('waiting for the other branches');
    return parts.join('; ');
  }

  /**
   * Why a run takes no answer now ('' when it does): one that is over would be
   * brought back to life by it, and a crashed one has nobody to act on it (UAT F206).
   */
  function notAnswering(entry) {
    const s = st(entry).status;
    if (s === 'crashed') return 'This run crashed: use Recover first, then answer';
    return UNFINISHED.has(s) ? '' : `The run is ${s}; it takes no more answers`;
  }

  async function askReply(runId, tokenId, replyId, note = '') {
    const entry = runs.get(runId);
    if (!entry) return { ok: false, error: 'Run not found.' };
    return locked(entry, async () => {
      const shut = notAnswering(entry);
      if (shut) return { ok: false, error: shut };
      const dry = Engine.askReply(st(entry), tokenId, replyId, note);
      if (!dry.ok) return dry;
      commit(entry, { type: 'ask-reply', tokenId, replyId, note: String(note || '') });
      await drain(entry);
      return { ok: true, run: summary(entry) };
    });
  }

  /**
   * Stop a run: every employee's session is closed, the Director's chat is
   * left as an ordinary chat. The worktree is kept (cleanup decides).
   */
  async function stopRun(runId) {
    const entry = runs.get(runId);
    if (!entry) return { ok: false, error: 'Run not found.' };
    return locked(entry, async () => {
      if (!UNFINISHED.has(st(entry).status)) return { ok: false, error: `The run is already ${st(entry).status}.` };
      settleFailedTurn(entry);   // every step ends with the run
      dropPermissions(entry, () => true, 'The run was stopped.');
      await endTeam(entry);
      clearClock(entry);
      clearTimeout(entry.timers.auto);
      for (const id of Object.keys(entry.waits)) clearWait(entry, id);
      entry.live.seats = [];
      commit(entry, { type: 'stop' });
      return { ok: true, run: summary(entry) };
    });
  }

  /**
   * The team stops (Stop, and the result merged, kept or discarded; UAT D-c,
   * F208): every member's chat is closed and the Director's Claude Code ends,
   * its chat kept to read (the result card, with its Undo, and what was said
   * stay there). Nothing of the run's keeps running in a folder that is gone.
   *
   * gently: a Director in the middle of a turn ends when that turn does. It is
   * often its own call that merged (an automatic merge at its finish, or
   * factory_result on the person's word), and it still has to say so.
   */
  async function endTeam(entry, { gently = false } = {}) {
    for (const [eid, emp] of Object.entries(entry.live.employees)) {
      if (emp.chatId && eid === MANAGER_ID) {
        let state = '';
        try { state = agents.isAlive(emp.chatId) ? agents.state(emp.chatId) || '' : ''; } catch { /* gone */ }
        if (gently && state && !RESTING.has(state)) endAfterTurn(entry, emp.chatId);
        else await endDirector(entry, emp.chatId);
      } else if (emp.chatId) {
        unwatch(entry, emp.chatId);
        chats.delete(emp.chatId);
        try { await agents.close(emp.chatId); } catch { /* gone */ }
        emp.chatId = '';
      }
      emp.busy = null; emp.queue = []; emp.workerHeld = null;
    }
  }

  async function endDirector(entry, chatId) {
    unwatch(entry, chatId);
    chats.delete(chatId);
    if (typeof agents.end === 'function') { try { await agents.end(chatId); } catch { /* gone */ } }
  }

  /** End the Director once its turn is over: idle that holds a moment, or DIRECTOR_GRACE_MS at the latest. */
  function endAfterTurn(entry, chatId) {
    let done = false, settle = null;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(settle); clearTimeout(entry.timers.end);
      try { agents.off(chatId, fn); } catch { /* gone */ }
      endDirector(entry, chatId).catch(() => {});
    };
    const fn = (ev) => {
      if (!ev) return;
      if (ev.type === 'exit') return finish();
      if (ev.type !== 'state') return;
      clearTimeout(settle);
      if (RESTING.has(ev.state)) { settle = setTimeout(finish, Math.min(settleMs, 3000)); settle.unref?.(); }
    };
    clearTimeout(entry.timers.end);
    entry.timers.end = setTimeout(finish, DIRECTOR_GRACE_MS);
    entry.timers.end.unref?.();
    agents.on(chatId, fn);
  }

  /** Stop timers (tests, shutdown). Runs stay on disk. */
  function dispose() {
    clearInterval(usageTimer);
    if (unsubscribeWorkers) { try { unsubscribeWorkers(); } catch { /* gone */ } unsubscribeWorkers = null; }
    for (const e of runs.values()) {
      clearClock(e);
      clearTimeout(e.timers.perm);
      clearTimeout(e.timers.auto);
      clearTimeout(e.timers.end);
      for (const k of Object.keys(e.timers)) if (k.startsWith('pcAway:')) clearTimeout(e.timers[k]);
      for (const id of Object.keys(e.waits)) clearWait(e, id);
      for (const id of Object.keys(e.watchers)) unwatch(e, id);
    }
  }

  /**
   * factory_delegate, from the Director's chat: a one-off job for someone on
   * the team, outside the drawn flow. It comes back to the Director.
   */
  async function delegateJob(chatId, employee, task) {
    const info = chatInfo(chatId);
    if (!info || info.employeeId !== MANAGER_ID) return { ok: false, error: 'Only the Director of a factory run hands out jobs.' };
    const entry = runs.get(info.runId);
    if (!entry) return { ok: false, error: 'That factory run no longer exists.' };
    return locked(entry, async () => {
      if (!['running', 'waiting'].includes(st(entry).status)) return { ok: false, error: `The run is ${st(entry).status}; jobs can be handed out while it runs.` };
      const emp = entry.live.employees[MANAGER_ID];
      const tokenId = (emp && emp.busy) || Engine.tokensFor(st(entry), MANAGER_ID)[0]?.id;
      if (!tokenId) return { ok: false, error: 'It is not your turn: hand out jobs while a step or decision is yours.' };
      const caps = { maxHandoffs: st(entry).snapshot.settings.caps.maxHandoffs + rr(entry).capExtra };
      const dry = Engine.delegate(st(entry), tokenId, employee, task, { caps });
      if (!dry.ok) return dry;
      const job = dry.run.tokens.find(t => t.delegatedBy === tokenId);
      commit(entry, { type: 'delegate', tokenId, employeeId: job.delegate.employeeId, task: job.delegate.task });
      if (emp && emp.busy === tokenId) emp.busy = null;
      settleFailedTurn(entry, info.employeeId);   // the Director acted: a failed turn of its own is behind it
      await drain(entry);
      const name = st(entry).snapshot.roster.find(r => r.id === job.delegate.employeeId)?.name;
      return { ok: true, message: `Handed to ${name}. Stop here and wait: their result comes back to you as a message, and then it is your turn again.` };
    });
  }

  /**
   * factory_result, from the Director's chat: carry out the person's decision
   * on the result when they gave it in the chat ("merge it").
   */
  async function resultFromManager(chatId, action, note = '') {
    const info = chatInfo(chatId);
    if (!info || info.employeeId !== MANAGER_ID) return { ok: false, error: 'Only the Director of a factory run can do this.' };
    const map = { merge: 'merge', keep: 'keep', discard: 'discard', changes: 'changes', reopen: 'changes', undo: 'undo' };
    const a = map[String(action || '').toLowerCase()];
    if (!a) return { ok: false, error: 'action is merge, keep, discard, changes or undo.' };
    const r = await finishAction(info.runId, a, { note });
    if (!r.ok) return r;
    const done = { merge: 'Merged.', keep: 'Kept on its branch.', discard: 'Discarded.', changes: 'Reopened: the run is back to work, and it is your turn.', undo: 'The merge is undone.' }[a];
    return { ok: true, message: done + ' Tell the person in a sentence.' };
  }

  /**
   * factory_status: where the run stands, in one block, for whoever in the
   * run asks (the Director after a long conversation or a compaction).
   */
  async function statusFor(chatId) {
    const info = chatInfo(chatId);
    if (!info) return { ok: false, error: 'This chat is not part of a factory run.' };
    const entry = runs.get(info.runId);
    if (!entry) return { ok: false, error: 'That factory run no longer exists.' };
    const s = st(entry), r = rr(entry), f = s.snapshot;
    const names = new Map(f.roster.map(x => [x.id, x.name]));
    const nodes = new Map(f.nodes.map(n => [n.id, n]));
    const lines = [`[Factory] Status of "${f.name}" (${s.status}), ${s.handoffs} handoffs so far.`];
    if (r.cr) lines.push('', 'Change request:', crBrief(r.cr, f.settings.crTemplate, r.cr.file));
    else lines.push('', `Task: ${s.task}`);
    lines.push('', 'Now:');
    for (const t of s.tokens) {
      const n = nodes.get(t.nodeId);
      const who = names.get(Engine.personOf(s, t)) || '';
      const what = t.delegate ? `${who}: a job you handed out (${t.delegate.task.slice(0, 120)})`
        : t.status === 'work' ? `${who} is working on "${n?.label || who}"`
        : t.status === 'answer' ? `${who} is asked "${n?.label || n?.decision?.question || ''}"`
        : t.status === 'ask' ? `the person is asked: ${n?.ask?.prompt || ''}`
        : t.status === 'join' ? `a branch waits at "${n?.label || 'Join'}"`
        : t.status === 'wait' ? `the flow waits at "${n?.label || 'Wait'}"`
        : t.status === 'delegated' ? 'you are waiting for a job you handed out'
        : t.status === 'idle' ? `${who} is waiting for its branches`
        : t.status;
      const wh = entry.live.employees[Engine.personOf(s, t)]?.workerHeld;
      const pcWait = wh && entry.live.employees[Engine.personOf(s, t)].busy === t.id ? ` (waiting for the PC ${wh.name}, which is offline)` : '';
      lines.push(`- ${what}${t.ws && t.ws !== 'main' ? ` (branch ${t.ws})` : ''}${pcWait}`);
    }
    if (!s.tokens.length) lines.push('- nothing is moving');
    const seats = Engine.branchesIn(s);
    if (seats.length) {
      lines.push('', 'Branches:');
      for (const b of seats) lines.push(`- ${names.get(b.rosterId) || b.rosterId}: ${b.list.map(x => `"${x.name}" ${x.out ? `out (round ${x.round})` : x.stopped ? `stopped in round ${x.round}` : x.escalated ? `escalated in round ${x.round}` : x.round ? `back (${x.round} round${x.round === 1 ? '' : 's'})` : 'not sent yet'}`).join(', ')}${b.unread ? `; ${b.unread} return${b.unread === 1 ? '' : 's'} not read yet` : ''}`);
    }
    // Departments whose Finish led on (phase 7a).
    const onward = Engine.departmentsOnward(s).filter(d => d.finished || d.round > 1);
    if (onward.length) {
      lines.push('', 'Departments:');
      for (const d of onward) lines.push(`- ${d.name} (${d.manager})${d.round > 1 ? `, round ${d.round}` : ''}: ${d.finished ? `finished and went on; its branch is on ${d.onAt ? `"${d.onAt}"` : 'its way back'}` : 'sent back, at work on its new round'}`);
    }
    const pcs = onPcsOf(entry);
    if (pcs.length) {
      lines.push('', 'Where people run (everyone else runs on this server):');
      for (const p of pcs) lines.push(`- ${p.employee}${p.step ? ` for "${p.step}"` : ''}: on the PC ${p.worker}${p.online ? '' : ' (offline)'}`);
      const off = [...new Set(pcs.filter(p => !p.online).map(p => p.worker))];
      if (off.length) lines.push(`PCs offline: ${off.join(', ')}. Steps on them wait until they are back; the rest of the run carries on.`);
    }
    const loops = loopsView(entry).filter(l => l.used > 0);
    if (loops.length) {
      lines.push('', 'Loops used (the person can raise a limit for this run; on their word, factory_control run-limits with edges { id: rounds }):');
      for (const l of loops) lines.push(`- "${l.from}" -> "${l.to}" (${l.edgeId}): ${l.used} of ${l.maxRounds || 'no limit'}${l.reopened ? ` (reopened ${l.reopened}x)` : ''}`);
    }
    const L = Engine.ledgerOf(s).items;
    if (L.length) {
      const open = L.filter(i => i.status === 'open' || i.status === 'claimed');
      lines.push('', `Review findings: ${open.length} open of ${L.length}.`);
      for (const i of open) lines.push(`- ${i.id} [${i.blocking ? 'blocking' : 'nit'}${i.status === 'claimed' ? ', said to be fixed' : ''}] ${i.text}`);
    }
    if (entry.live.permissions.length) lines.push('', `Permission requests waiting: ${entry.live.permissions.map(p => `${p.id} (${p.employee}: ${p.toolName})`).join(', ')}`);
    try {
      const d = await git.git(['diff', '--stat=100', `${r.baseCommit}..HEAD`, '--', '.', ':(exclude).claude/skills'], r.worktree);
      const stat = d.stdout.split('\n').filter(Boolean).slice(-15).join('\n');
      lines.push('', `Changes since the run started (${String(r.baseCommit).slice(0, 12)}):`, stat ? stat.split('\n').map(x => '  ' + x).join('\n') : '  (none yet)');
    } catch { /* best effort */ }
    const recent = s.history.filter(h => h.type === 'handoff').slice(-6).map(h => `- ${names.get(h.by) || h.by}: ${String(h.summary || '').split('\n')[0].slice(0, 160)}`);
    if (recent.length) lines.push('', 'Recent handoffs:', ...recent);
    const u = usageOf(r);
    lines.push('', `Spent so far: ${u.turns} turns in ${u.chats} chats${u.costUsd ? `, about $${u.costUsd.toFixed(2)}` : ''}; ${Math.round(timeLeft(entry.rec, Date.now()) / 60000)} min of the time limit left.`);
    const Tk = tickOf(entry);
    lines.push(`Your ticker: every ${Tk.minutes} min${Tk.fixed ? ' (set by the person)' : Tk.chosen ? '' : ' (default; set it with factory_tick)'}, only when you are idle.`);
    const Lm = limitsOf(entry);
    const pace = (w, k) => { const t = windowTimePct(w, k); return t === null ? '' : ` with ${Math.round(t)}% of its time passed`; };
    lines.push(`Usage limits the person set: pause at ${Lm.pauseAt5h}% of the 5-hour window and ${Lm.pauseAtWeek}% of the week${Lm.paceOnly ? ` only when ahead of pace (used % above the % of the window's time passed), and always at ${Lm.paceCeiling}%${Lm.paceResumeBehind ? `; paused for that, it carries on once ${Lm.paceResumeBehind} points behind pace` : ''}` : ''}${usageNow?.fiveHour ? ` (now ${Math.round(usageNow.fiveHour.utilization)}%${Lm.paceOnly ? pace(usageNow.fiveHour, 'fiveHour') : ''} and ${Math.round(usageNow.week?.utilization || 0)}%${Lm.paceOnly ? pace(usageNow.week, 'week') : ''})` : ''}; ${Lm.maxParallel ? `at most ${Lm.maxParallel} at once` : 'no limit on people at once'}${Lm.oneAtATimeAbove ? `, one at a time above ${Lm.oneAtATimeAbove}%` : ''}.${entry.live.seats.length ? ` Waiting for a seat: ${entry.live.seats.length}.` : ''}`);
    return { ok: true, content: [{ type: 'text', text: lines.join('\n') }] };
  }

  /**
   * factory_control, from the Director's chat: pause or resume the run, or
   * change its usage limits, when the person asks (or to stay inside them).
   */
  async function controlFromManager(chatId, { action, reason = '', limits = null, mode = '', resumeOnReset = false, worker = '', edges = null, maxMinutes, maxHandoffs } = {}) {
    const info = chatInfo(chatId);
    if (!info || info.employeeId !== MANAGER_ID) return { ok: false, error: 'Only the Director of a factory run can do this.' };
    if (action === 'pause') {
      const now = mode === 'now';
      const r = await pause(info.runId, { by: 'manager', reason, mode: now ? 'now' : 'finish', resumeOnReset: !!resumeOnReset });
      if (!r.ok) return r;
      const p = r.run.paused || {};
      return {
        ok: true,
        message: `Paused. Nobody new starts a step; ${now ? `${(p.stopped || []).length ? 'the turns in progress were stopped, and those people' : 'nobody was mid-turn; everyone'} carries on at Resume` : 'whoever is mid-turn finishes it'}. `
          + (resumeOnReset ? `It resumes by itself when the usage window resets${p.resetsAt ? ` (after ${p.resetsAt})` : ''}, or with action "resume".` : 'Resume with action "resume" when the person says so.'),
      };
    }
    if (action === 'resume') {
      const r = await resume(info.runId, { reason: reason ? 'the Director resumed it: ' + reason : '' });
      return r.ok ? { ok: true, message: 'Resumed.' } : r;
    }
    if (action === 'limits') {
      const r = await setLimits(info.runId, limits || {});
      return r.ok ? { ok: true, message: 'Limits now: ' + JSON.stringify(r.run.limits) } : r;
    }
    if (action === 'move-to-server') {
      // On the person's word: the steps a PC that stayed away holds run here instead.
      const r = await moveToServer(info.runId, { worker });
      return r.ok ? { ok: true, message: 'Moved: those steps run on the Crundi server from the run\'s worktree now, and those people stay on the server for the rest of the run.' } : r;
    }
    if (action === 'run-limits') {
      // On the person's word: this run's loop limits and caps (not the factory's).
      const r = await setRunLimits(info.runId, { edges, maxMinutes, maxHandoffs }, { by: 'manager' });
      if (!r.ok) return r;
      return { ok: true, message: r.message + ' Loops now: ' + (r.run.loops.map(l => `${l.from} -> ${l.to} (${l.edgeId}) ${l.used} of ${l.maxRounds || 'no limit'}`).join('; ') || 'none') + `. Caps: ${r.run.caps.maxMinutes} minutes (${r.run.caps.usedMinutes} used), ${r.run.caps.maxHandoffs} handoffs (${r.run.caps.handoffs} made).` };
    }
    return { ok: false, error: 'action is pause, resume, limits, run-limits or move-to-server.' };
  }

  /**
   * factory_message, from the Director's chat: a message into the chat of
   * someone who is mid-step (a correction, a heads-up), delivered like the
   * person typing into it. Only while that person holds a step: otherwise
   * there is nobody to tell, and factory_delegate or the next step's notes
   * are the way.
   */
  async function messageFromManager(chatId, employee, text, { interrupt = false, hold = false } = {}) {
    const info = chatInfo(chatId);
    const entry = info && runs.get(info.runId);
    if (info && !entry) return { ok: false, error: 'That factory run no longer exists.' };
    // The Director messages anyone; a manager only its own department,
    // nested departments included.
    const top = !!info && info.employeeId === MANAGER_ID;
    if (!info || (!top && !isManagerPerson(entry, info.employeeId))) return { ok: false, error: 'Only the Director or a manager of a factory run can do this.' };
    const body = String(text || '').trim().slice(0, 6000);
    if (!body) return { ok: false, error: 'Say what to tell them (text).' };
    return locked(entry, async () => {
      const roster = st(entry).snapshot.roster;
      const want = String(employee || '').trim().toLowerCase();
      const mine = departmentIds(entry, info.employeeId);
      const mineNames = roster.filter(x => mine.has(x.id)).map(x => x.name).join(', ');
      const r = roster.find(x => x.id !== MANAGER_ID && x.id !== info.employeeId && (x.id.toLowerCase() === want || x.name.toLowerCase() === want));
      if (!r) return { ok: false, error: `Nobody called "${employee}" is on your team. The team: ${mineNames}.` };
      if (!mine.has(r.id)) {
        const dept = roster.find(x => x.id === info.employeeId)?.department || '';
        return { ok: false, error: `${r.name} is not in your department${dept ? ` ("${dept}")` : ''}, so you cannot message them. You can message: ${mineNames || 'nobody yet'}. For anyone else, tell ${nameOf(entry, managerOfPerson(entry, info.employeeId))}: in your handoff, or by escalating.` };
      }
      const sender = top ? 'the Director' : nameOf(entry, info.employeeId);
      let emp = entry.live.employees[r.id];
      // A manager waiting for its branches holds its place: it can be told
      // (it may then send another branch out, or go on waiting).
      const waiting = st(entry).tokens.find(t => t.status === 'idle' && Engine.personOf(st(entry), t) === r.id);
      if (waiting && !(emp && emp.busy)) {
        const s = await ensureSession(entry, r.id);
        if (!s.ok) return { ok: false, error: `Could not reach ${r.name}: ${s.error}` };
        emp = entry.live.employees[r.id];
        const sent = sendTo(emp.chatId, `[Factory] A message from ${sender} while you wait for your branches:\n\n${body}\n\nYou are still waiting. If this changes what you want, you may send another branch out now (factory_handoff with send); otherwise do nothing and you are woken when a branch comes back.`, { synthetic: true });
        if (sent && sent.ok === false) return { ok: false, error: `Could not reach ${r.name}: ${sent.error}` };
        commit(entry, { type: 'manager-message', employeeId: r.id, text: body, ...(top ? {} : { by: info.employeeId }), waiting: true });
        writeCache(entry);
        return { ok: true, message: `Told ${r.name}, who is waiting for its branches. It does not end their wait.` };
      }
      if (!emp || !emp.busy || !emp.chatId || !agents.isAlive(emp.chatId)) {
        const busy = Object.entries(entry.live.employees).filter(([id, e]) => mine.has(id) && e.busy && e.chatId).map(([id]) => roster.find(x => x.id === id)?.name).filter(Boolean);
        return { ok: false, error: `${r.name} is not working on a step right now, so there is nobody to tell. ${top ? 'Hand them a job with factory_delegate when it is your turn, or leave a note for their next step.' : 'If their branch is out, they are between steps: tell whoever is working in it now, or wait for it to come back. If it is back, say it in the message when you send it out again.'}${busy.length ? ` Working now: ${busy.join(', ')}.` : ''}` };
      }
      const t = st(entry).tokens.find(x => x.id === emp.busy);
      const node = st(entry).snapshot.nodes.find(n => n.id === t?.nodeId);
      // Stop their turn first, the way the person's Stop button does, so the
      // message is read now rather than when they next pause.
      if (interrupt && agents.interrupt) { try { await agents.interrupt(emp.chatId); } catch { /* it may have just ended */ } }
      // Held: told to wait, so an idle step is expected, not a stall.
      const wasHeld = !!emp.held;
      emp.held = !!hold;
      const tail = hold
        ? holdText(`${sender} tells you to carry on`)
        : wasHeld ? 'You may carry on with your step now.' : 'Carry on with your step; this message does not end it.';
      const sent = sendTo(emp.chatId, `[Factory] A message from ${sender}${interrupt ? ' (your turn was stopped for it)' : ''} while you work on "${node?.label || (t?.delegate ? 'the job it gave you' : 'your step')}":\n\n${body}\n\n${tail}`, { synthetic: true });
      if (sent && sent.ok === false) { emp.held = wasHeld; return { ok: false, error: `Could not reach ${r.name}: ${sent.error}` }; }
      commit(entry, { type: 'manager-message', employeeId: r.id, text: body, ...(top ? {} : { by: info.employeeId }), ...(interrupt ? { interrupt: true } : {}), ...(hold ? { hold: true } : {}) });
      writeCache(entry);
      return { ok: true, message: hold ? `Told ${r.name} to wait. Send them another message (without hold) to let them carry on.` : `Told ${r.name}${interrupt ? ' (their turn was stopped first)' : ''}. It does not end their step.` };
    });
  }

  /**
   * A trigger of this run's factory fired again while the run is going (a
   * second alert, a repeat call): the Director hears about it, marked as
   * arriving mid-run, with the whole request in a file, and decides whether
   * it changes anything. Queued behind the Director's turn if it is busy.
   */
  async function tellFromTrigger(runId, { trigger, cr, request = null, idem = '', source = '' } = {}) {
    const entry = runs.get(runId);
    if (!entry) return { ok: false, error: 'That run no longer exists.' };
    if (!UNFINISHED.has(st(entry).status)) return { ok: false, error: 'That run has finished.' };
    const m = entry.live.employees[MANAGER_ID];
    if (!m || !m.chatId || !agents.isAlive(m.chatId)) return { ok: false, error: 'The Director is not running.' };
    return locked(entry, async () => {
      let file = '';
      if (request) {
        const dir = join(runDir(runId), 'shared', 'triggers');
        mkdirSync(dir, { recursive: true });
        const n = (st(entry).history || []).filter(h => h.type === 'trigger-message').length + 1;
        file = join(dir, `${String(n).padStart(3, '0')}-${(idem || 'request').replace(/[^\w.\-]+/g, '_').slice(0, 60)}.json`);
        writeFileSync(file, JSON.stringify(request, null, 2));
      }
      const t = normalizeTemplate(st(entry).snapshot.settings.crTemplate);
      const filled = t.filter(sec => (cr.sections || {})[sec.id]).map(sec => `${sec.label}:\n${cr.sections[sec.id]}`);
      const text = [
        `[Factory] Mid-run: the trigger "${trigger.name}" fired again while this run is under way (${source || trigger.kind}${request?.receivedAt ? `, ${request.receivedAt}` : ''}). This is not a new run and not an instruction by itself.`,
        'Decide whether it needs acting on: it may be the same issue you are already working on (a repeat, an update, a resolution), in which case fold in what is new or note it and carry on; or something different, which you can take on in this run if it fits, or leave and tell the person in your result. Nothing needs doing just because it arrived.',
        '',
        `Title: ${cr.title}`,
        ...(filled.length ? ['', ...filled] : []),
        '',
        requestContext(trigger, { cr, idem, file, request }),
      ].join('\n');
      const sent = sendTo(m.chatId, text.slice(0, 30000), { synthetic: true });
      if (sent && sent.ok === false) return { ok: false, error: sent.error || 'Could not reach the Director.' };
      commit(entry, { type: 'trigger-message', triggerId: trigger.id, name: trigger.name, title: cr.title, key: idem || '', file });
      writeCache(entry);
      return { ok: true };
    });
  }

  /** Switch the team between asking (the Director or Gatekeeper) and bypass. */
  async function setTeamMode(runId, mode) {
    const entry = runs.get(runId);
    if (!entry) return { ok: false, error: 'Run not found.' };
    if (mode !== 'bypass' && mode !== 'ask') return { ok: false, error: 'mode is "ask" or "bypass".' };
    return locked(entry, async () => {
      if (rr(entry).teamMode === mode) return { ok: true, run: summary(entry) };
      commit(entry, { type: 'team-mode', mode });
      return { ok: true, run: summary(entry), message: 'Each employee switches the next time they start a step.' };
    });
  }

  /** The run's journal from `from` on, for the live graph and its replay. */
  function runEvents(runId, from = 0) {
    const entry = runs.get(runId);
    if (!entry) return { ok: false, error: 'Run not found.' };
    const all = readJournal(runId);
    const start = Math.max(0, Math.min(all.length, Number(from) || 0));
    return { ok: true, from: start, total: all.length, events: all.slice(start) };
  }

  /** Does this chat belong to a run that has not finished? (The close guard.) */
  function guardsChat(chatId) {
    const info = chatInfo(chatId);
    if (!info) return null;
    const entry = runs.get(info.runId);
    if (!entry || !UNFINISHED.has(st(entry).status)) return null;
    return summary(entry);
  }

  // ─── Secrets the factory may use (factory-secrets.js) ───

  /** Is the run one whose chats can still be using a secret? Paused counts. */
  const secretsLive = (entry) => UNFINISHED.has(st(entry).status) && st(entry).status !== 'crashed';

  /**
   * What a secret_run from this chat means. null when the chat is not part of
   * a factory run. Otherwise: who asks, whether the secret is on the
   * factory's list, how it is decided (factory-secrets.js decide()), the PIN
   * if the person unlocked it for this run, and a refusal if the command is
   * one a factory may never run (sudo, restarting Crundi, pushing…).
   */
  function secretContext(chatId, secretId, command = '') {
    const info = chatInfo(chatId);
    const entry = info && runs.get(info.runId);
    if (!entry) return null;
    const live = secretsLive(entry);
    const listed = live && (st(entry).snapshot.settings.secrets || []).includes(secretId);
    const emp = st(entry).snapshot.roster.find(r => r.id === info.employeeId);
    const employee = info.employeeId === GATEKEEPER_ID ? 'Gatekeeper' : emp?.name || info.employeeId;
    const deny = command ? hardDeny({ toolName: 'Bash', input: { command } }) : '';
    return {
      runId: st(entry).id, employeeId: info.employeeId, employee, listed,
      route: decideSecret({ employeeId: info.employeeId, listed }),
      pin: listed ? vault.pin(st(entry).id, secretId) : '',
      deny,
    };
  }

  /**
   * An employee wants to use a listed secret: put it to the Gatekeeper (or
   * the Director) as a "[Factory] Secret request", batched and answered like a
   * permission request. Resolves { allow, message, by }.
   */
  function askSecret(chatId, { secretId, secretName, command, envName = 'SECRET', reason = '' } = {}) {
    const info = chatInfo(chatId);
    const entry = info && runs.get(info.runId);
    if (!entry) return Promise.resolve({ allow: false, message: 'This chat is not part of a running factory.', by: 'crundi' });
    return new Promise((resolveOuter) => {
      let done = false, item = null;
      const finish = (r) => { if (done) return; done = true; clearTimeout(timer); resolveOuter(r); };
      const timer = setTimeout(() => {
        locked(entry, async () => {
          if (done || !item) return finish({ allow: false, message: 'Nobody answered the secret request in time.', by: 'crundi' });
          entry.live.permissions = entry.live.permissions.filter(p => p !== item);
          decided(entry, item, 'dropped', 'crundi', { reason: 'not answered in time' });
          finish({ allow: false, message: denyMessage('nobody answered the secret request in time', 'Crundi'), by: 'crundi' });
        });
      }, secretAskMs);
      timer.unref?.();
      locked(entry, async () => {
        if (!secretsLive(entry)) return finish({ allow: false, message: denyMessage(`the run is ${st(entry).status}`, 'Crundi'), by: 'crundi' });
        const emp = st(entry).snapshot.roster.find(r => r.id === info.employeeId);
        const clipped = (v, n) => { const t = String(v ?? ''); return t.length > n ? t.slice(0, n) + '…' : t; };
        item = {
          id: 'p' + (rr(entry).perms.seq + 1), kind: 'secret',
          chatId, employeeId: info.employeeId, employee: emp?.name || info.employeeId,
          toolName: 'secret_run', displayName: 'secret_run', description: '',
          // The secret's name and the command, never its value.
          input: { secret: String(secretName || ''), secretId: String(secretId || ''), command: clipped(command, 4000), envName: String(envName || 'SECRET'), reason: clipped(reason, 1000) },
          at: now(), sent: false,
          resolve: (r) => finish(r),
        };
        commit(entry, { type: 'perm-asked', id: item.id, kind: 'secret', employeeId: item.employeeId, employee: item.employee, toolName: item.toolName, input: item.input });
        entry.live.permissions.push(item);
        writeCache(entry);
        scheduleDelivery(entry);
      });
    });
  }

  /**
   * The person typed a listed secret's PIN (after a restart, or a run started
   * by a trigger): keep it for the rest of the run.
   */
  function rememberSecret(runId, secretId, pin) {
    const entry = runs.get(runId);
    if (!entry || !secretsLive(entry) || !pin) return false;
    if (!(st(entry).snapshot.settings.secrets || []).includes(secretId)) return false;
    vault.remember(runId, secretId, pin);
    return true;
  }

  /** A PIN that no longer opens its secret (it was recreated): drop it. */
  function forgetSecret(runId, secretId) { vault.forget(runId, secretId); }
  /** A secret was re-locked: runs holding its old lock keep it unlocked with the new one. */
  function relockSecret(secretId, oldPin, newPin) { return vault.replacePin(secretId, oldPin, newPin); }

  /**
   * One use of a secret by the team, for the journal: its name, who used it,
   * who approved it and whether it was pre-authorised. Never a value or a PIN.
   */
  function secretUsed(runId, { secretId = '', secretName = '', employeeId = '', employee = '', approvedBy = [], preauthorised = false, ok = true } = {}) {
    const entry = runs.get(runId);
    if (!entry) return Promise.resolve();
    return locked(entry, async () => {
      commit(entry, { type: 'secret-used', secretId: String(secretId), secret: String(secretName), employeeId: String(employeeId), employee: String(employee), approvedBy: (Array.isArray(approvedBy) ? approvedBy : []).map(String), preauthorised: !!preauthorised, ok: !!ok });
    });
  }

  /** Which of a run's listed secrets are unlocked now (ids, never PINs). */
  function unlockedSecrets(runId) { return vault.unlocked(runId); }

  return { load, startRun, tellFromTrigger, handoff, askReply, endWait, resume, pause, recover, stopRun, finishAction, runDiff, runEvents, guardsChat, delegateJob, resultFromManager, setTeamMode, statusFor, setLimits, setRunLimits, controlFromManager, moveToServer, messageFromManager, tickFromManager, listRuns, cardRuns, getRun, activeRunFor, chatInfo, runOfChat, answerPermissions, personDecides, waitsForChat, setManagerMode, watchUsage, dispose, halt, secretContext, askSecret, rememberSecret, forgetSecret, relockSecret, secretUsed, unlockedSecrets };
}

/**
 * What the phone's live card says about a run, carried by the Director's chat:
 * working while anyone on the team works, "needs you" for a question, a
 * limit, a crash, the result or the Director talking to the person, waiting
 * while paused, idle (the card goes) once the run is over.
 * @param {object} run           a run summary (status, waitingOn, tokens, factoryName)
 * @param {string} managerState  the Director chat's own state
 */
export function factoryLiveCard(run, managerState = 'idle') {
  const active = ['starting', 'running', 'waiting', 'paused', 'finishing', 'crashed'].includes(run.status);
  const busy = (run.tokens || []).find(t => t.status === 'work' || t.status === 'answer');
  let state;
  if (!active) state = 'idle';
  else if (run.status === 'crashed' || run.status === 'finishing' || run.waitingOn === 'ask' || run.waitingOn === 'cap' || run.waitingOn === 'manager' || managerState === 'needs-input') state = 'needs-input';
  else if (run.status === 'paused') state = 'waiting';
  else state = busy || managerState === 'working' ? 'working' : 'waiting';
  const doing = state === 'needs-input' ? (run.status === 'finishing' ? 'done, your decision' : run.status === 'crashed' ? 'crashed' : 'needs you')
    : run.status === 'paused' ? 'paused'
    : !active ? run.status
    : busy ? `${busy.employee || 'someone'} ${busy.status === 'answer' ? 'deciding' : 'working'}`
    : (run.tokens || []).find(t => t.status === 'wait') ? `waiting: ${(run.tokens || []).find(t => t.status === 'wait').label}` : 'between steps';
  return { state, title: `${run.factoryName}: ${doing}` };
}

/** A run's spend, from its journaled usage: totals and per person. */
export function usageOf(r) {
  const out = { costUsd: 0, turns: 0, chats: 0, byEmployee: {} };
  for (const u of Object.values(r.usage || {})) {
    out.costUsd += u.costUsd || 0; out.turns += u.turns || 0; out.chats++;
    const b = out.byEmployee[u.employeeId] || (out.byEmployee[u.employeeId] = { costUsd: 0, turns: 0 });
    b.costUsd += u.costUsd || 0; b.turns += u.turns || 0;
  }
  out.costUsd = Math.round(out.costUsd * 10000) / 10000;
  out.activeMs = r.time ? r.time.activeMs + (r.time.since ? Math.max(0, Date.now() - Date.parse(r.time.since)) : 0) : 0;
  return out;
}

/** A commit subject from a summary: its first sentence, kept short. */
function shortSubject(text) {
  const first = String(text || '').split('\n')[0].trim();
  const sentence = (first.match(/^.+?[.!?](\s|$)/) || [first])[0].trim().replace(/[.!?]$/, '');
  return sentence.length > 72 ? sentence.slice(0, 71).trimEnd() + '…' : sentence;
}

/**
 * The real team: claude-ui chats. Each gets the Crundi tools through its own
 * --mcp-config file (in the data dir, never in the worktree), carrying the
 * chat id and the run id so factory_handoff is offered and lands in the right
 * place.
 */
export function claudeUiAgents(claudeUi, { dataDir }) {
  const dir = join(dataDir, 'factory-mcp');
  return {
    async spawn(o) {
      // A relaunch (bypass switched on, a recovery) keeps the chat's id, so
      // the person's tab stays where it is.
      const id = o.id && /^[0-9a-f]{16}$/.test(o.id) && !claudeUi.has(o.id) ? o.id : randomBytes(8).toString('hex');
      let mcpConfigFile = '';
      try {
        mkdirSync(dir, { recursive: true });
        mcpConfigFile = join(dir, `${id}.json`);
        writeFileSync(mcpConfigFile, JSON.stringify({
          mcpServers: {
            crundi: {
              command: 'node',
              args: [fileURLToPath(new URL('./mcp-stdio.js', import.meta.url))],
              env: {
                CRUNDI_API_URL: claudeUi.apiUrl || '',
                CRUNDI_API_KEY: claudeUi.apiKey || '',
                CRUNDI_PROJECT: o.project,
                CRUNDI_CHAT_ID: id,
                CRUNDI_CHAT_TOKEN: chatToken(id, o.project),
                CRUNDI_FACTORY_RUN: o.runId,
              },
            },
          },
        }, null, 2), { mode: 0o600 });
      } catch { mcpConfigFile = ''; }
      return claudeUi.create(o.project, {
        id,
        title: o.title,
        cwd: o.cwd,
        model: o.model || '',
        effort: o.effort || '',
        skipPermissions: !!o.skipPermissions,
        permissionMode: o.permissionMode || '',
        sessionMode: o.resumeId ? 'resume' : 'new',
        resumeId: o.resumeId || '',
        background: !!o.background,
        systemPromptExtra: o.systemPromptExtra,
        factory: { runId: o.runId, role: o.role, employeeId: o.employeeId, ...(o.short ? { short: o.short } : {}) },
        addDirs: o.addDirs,
        extraEnv: { CRUNDI_FACTORY_RUN: o.runId },
        allowedTools: o.allowedTools,
        disallowedTools: o.disallowedTools,
        mcpConfigFile,
        // 'worker:<id>': the chat runs on that PC (workers-chats.js).
        ...(o.where ? { where: o.where } : {}),
        // The person's own auto-compact size (phase 7a, 2.2), only when set.
        ...(o.autocompact ? { launchAutocompact: o.autocompact } : {}),
      });
    },
    send: (id, text, opts) => claudeUi.sendMessage(id, text, opts && opts.synthetic ? { synthetic: true } : {}),
    close: (id) => claudeUi.close(id),
    // Ends the chat's Claude Code and keeps the chat (exited, its transcript readable).
    end: (id) => (claudeUi.endProcess ? claudeUi.endProcess(id) : claudeUi.close(id)),
    interrupt: (id) => claudeUi.interrupt(id),
    isAlive: (id) => !!(claudeUi.has(id) && claudeUi.meta(id)?.running),
    sessionUuid: (id) => claudeUi.meta(id)?.sessionId || '',
    // Why the chat's last turn failed ('' when it did not): Claude Code's is_error with its reason.
    lastTurnFailed: (id) => (claudeUi.lastTurnFailed ? claudeUi.lastTurnFailed(id) : ''),
    state: (id) => claudeUi.meta(id)?.state || '',
    // When anyone (the runner or the person) last sent into the chat, in ms.
    sentAt: (id) => claudeUi.meta(id)?.lastSendAt || 0,
    respond: (id, r) => claudeUi.respond(id, r),
    // The Director's own permission requests wait in its chat (managerMode
    // normal): the run's view lists them as waiting on the person (UAT WC-9).
    pendingFor: (id) => (claudeUi.pendingFor ? claudeUi.pendingFor(id) : []),
    onPendingChange: (cb) => (claudeUi.onPendingChange ? claudeUi.onPendingChange(cb) : undefined),
    setPermissionMode: (id, mode) => claudeUi.setPermissionMode(id, mode),
    onPermission: (cb) => claudeUi.onFactoryPermission(cb),
    setFactoryWaits: (fn) => (claudeUi.setFactoryWaits ? claudeUi.setFactoryWaits(fn) : undefined),
    addCard: (id, card) => claudeUi.addCard(id, card),
    // Every skill this chat has loaded so far, in order (Skill tool calls).
    skillsUsed: (id) => ((claudeUi.history(id) || {}).messages || [])
      .filter(m => m.kind === 'tool' && m.name === 'Skill')
      .map(m => String(m.input?.skill || m.input?.command || m.input?.name || '').replace(/^\//, ''))
      .filter(Boolean),
    patchCard: (id, entryId, patch) => claudeUi.patchCard(id, entryId, patch),
    // What this person is doing right now, in a few words, for the live graph:
    // the tool in flight (or the last one), thinking, or writing.
    activity: (id) => {
      const h = claudeUi.history(id);
      if (!h) return null;
      const msgs = h.messages || [];
      const base = (p) => String(p || '').split(/[\\/]/).pop();
      const clip = (t, n = 60) => { t = String(t || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
      let text = '';
      for (let i = msgs.length - 1; i >= 0 && i >= msgs.length - 40; i--) {
        const m = msgs[i];
        if (m.kind === 'tool') {
          const n = String(m.name || ''), inp = m.input || {};
          text = /^(Edit|Write|MultiEdit|NotebookEdit)$/.test(n) ? 'Editing ' + base(inp.file_path || inp.notebook_path)
            : n === 'Read' ? 'Reading ' + base(inp.file_path)
            : n === 'Bash' ? 'Running ' + clip(inp.command, 50)
            : /^(Grep|Glob)$/.test(n) ? 'Searching ' + clip(inp.pattern, 40)
            : /^Web/.test(n) ? 'Reading the web'
            : /^(Task|Agent)$/.test(n) ? 'Delegating: ' + clip(inp.description, 40)
            : n === 'Skill' ? 'Using /' + clip(inp.skill || inp.command, 30)
            : /factory_handoff$/.test(n) ? 'Handing off'
            : /factory_permission$/.test(n) ? 'Answering permissions'
            : /factory_delegate$/.test(n) ? 'Handing out a job'
            : /factory_status$/.test(n) ? 'Checking where the run stands'
            : /factory_result$/.test(n) ? 'Acting on your decision'
            : /rename_chat$/.test(n) ? 'Naming its chat'
            : n === 'ToolSearch' ? 'Loading its tools'
            : n === 'TodoWrite' ? 'Updating its to-do list'
            : n.replace(/^mcp__\w+__/, '').replace(/_/g, ' ');
          break;
        }
        if (m.kind === 'thinking') { text = 'Thinking'; break; }
        if (m.kind === 'assistant-text') { text = 'Writing: ' + clip(m.text, 50); break; }
        if (m.kind === 'user') { text = 'Reading its instructions'; break; }
      }
      const state = h.state || '';
      return { state, text: state === 'idle' ? (text ? 'Idle · last: ' + text : 'Idle') : (text || 'Starting'), at: msgs.length ? (msgs[msgs.length - 1].at || '') : '' };
    },
    // Cost and turns so far. The CLI's cost is cumulative per process, so a
    // relaunch on the same chat id (bypass, recovery) starts a new segment.
    usage: (id) => {
      let cost = 0, seg = 0, turns = 0, ms = 0;
      for (const m of ((claudeUi.history(id) || {}).messages || [])) {
        if (m.kind !== 'result') continue;
        const c = Number(m.costUsd) || 0;
        if (c < seg) { cost += seg; }
        seg = c;
        turns += Number(m.numTurns) || 0;
        ms += Number(m.durationMs) || 0;
      }
      return { costUsd: Math.round((cost + seg) * 1e6) / 1e6, turns, durationMs: ms };
    },
    on: (id, fn) => claudeUi.on(id, fn),
    off: (id, fn) => claudeUi.off(id, fn),
  };
}
