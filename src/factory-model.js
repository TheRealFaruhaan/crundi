/**
 * factory-model.js — what a factory is, and whether it is allowed to run.
 *
 * A factory is a workflow template: a roster of AI employees and a graph of
 * nodes and edges that routes a task between them. This module is pure (no
 * I/O): it shapes untrusted definitions into a known form (normalize) and
 * proves a definition can always finish (validate). The runner and the editor
 * both lean on the graph helpers exported at the bottom.
 *
 * Spec: specs/factory.md §2 and §3.
 *
 * ─── Shape ───
 *
 *   { id, name, description, version, createdAt, updatedAt,
 *     settings: { managerMode, mergeMode, setupCommand, secrets:[secretId], caps:{ maxHandoffs, maxMinutes, tokenBudget } },
 *     roster:   [ { id, name, persona, model, effort, memory, tools:{ allow, deny }, skills, runsOn } ],
 *     nodes:    [ { id, type, label, position:{x,y}, employeeId?, runsOn?, decision?, ask?, join? } ],
 *     edges:    [ { id, kind, source, sourceHandle, target, requireNote, noteLabel, maxRounds } ] }
 *
 * Node types and their outputs (sourceHandle of the edges leaving them):
 *
 *   start     out                      — exactly one, into the Director
 *   manager   out, finish              — finish is wired to End and cannot be removed
 *   employee  out
 *   decision  yes,no | <option ids> | <option ids>,none (pick many)
 *   join      out                      — closes the fan-out named in join.forkId
 *   ask       <reply ids>              — a question for the human
 *   end       (none)
 *
 * Every output takes exactly one flow edge. Note edges (kind 'note') leave
 * from the special handle 'note' of an agent node (manager / employee) to
 * another agent node; they carry a message and never move control.
 *
 * ─── Why it always ends ───
 *
 * validate() refuses to run a factory unless:
 *   - End is reachable from every node, and every node from Start;
 *   - every decision answer and every ask reply is wired;
 *   - every cycle passes through an edge with a round limit (so with all
 *     limited edges removed the graph is acyclic);
 *   - every pick-many fan-out is closed by exactly one Join, and its branches
 *     neither jump out before the Join nor are jumped into from outside.
 *
 * At runtime a used-up limited edge disappears and control escalates to the
 * Director, whose Finish always reaches End; run caps bound the rest. So a
 * valid factory cannot loop forever.
 */

import { mentionsInFactory } from './factory-skills.js';
import { normalizeTemplate } from './factory-cr.js';

// ─── Constants ───

export const NODE_TYPES = ['start', 'manager', 'employee', 'decision', 'join', 'ask', 'wait', 'end'];
/**
 * Wait kinds: a fixed time, until a clock time, until a command succeeds
 * (polled in the worktree), or until a signal (a secret URL, or the person).
 * Every wait is bounded, so it never breaks the guarantee that a run ends;
 * the last two have a "Timed out" route.
 */
export const WAIT_KINDS = ['time', 'until', 'command', 'signal'];
export const AGENT_TYPES = ['manager', 'employee'];
export const DECISION_KINDS = ['yesno', 'one', 'many'];
export const EDGE_KINDS = ['flow', 'note'];
export const MEMORY_MODES = ['keep', 'fresh'];
export const MANAGER_MODES = ['normal', 'bypass'];
export const MERGE_MODES = ['ask', 'auto'];
export const MANAGER_ID = 'manager';

export const LIMITS = {
  nodes: 200,
  edges: 600,
  roster: 50,
  options: 12,
  name: 80,
  label: 120,
  text: 20_000,        // persona, question, prompt
  short: 500,          // note labels, setup command
  rounds: 100,
  branches: 24,        // per manager node
};

export const DEFAULT_CAPS = { maxHandoffs: 200, maxMinutes: 8 * 60, tokenBudget: 0 }; // 0 = no budget
export const TEAM_MODES = ['ask', 'bypass'];

/**
 * Permission presets: kinds of request the whole team may make from the
 * start, so they never reach the Director. 'tests' also grants the project's
 * own test/build/lint scripts, read at run start (factory-permissions.js).
 */
export const PERMISSION_PRESETS = {
  'git-read': { label: 'Read git (status, diff, log)', rules: ['Bash(git status:*)', 'Bash(git diff:*)', 'Bash(git log:*)', 'Bash(git show:*)', 'Bash(git branch --show-current:*)'] },
  tests: { label: 'Tests, builds and linters', rules: ['Bash(npm test:*)', 'Bash(npm run test:*)', 'Bash(npm run build:*)', 'Bash(npm run lint:*)', 'Bash(npx tsc:*)', 'Bash(pytest:*)', 'Bash(python -m pytest:*)', 'Bash(cargo test:*)', 'Bash(cargo build:*)', 'Bash(go test:*)', 'Bash(go build:*)', 'Bash(make test:*)', 'Bash(make build:*)', 'Bash(make lint:*)'] },
  packages: { label: 'Install packages', rules: ['Bash(npm install:*)', 'Bash(npm ci:*)', 'Bash(yarn add:*)', 'Bash(yarn install:*)', 'Bash(pnpm add:*)', 'Bash(pnpm install:*)', 'Bash(pip install:*)', 'Bash(cargo add:*)', 'Bash(go get:*)'] },
  web: { label: 'Search the web and read docs', rules: ['WebSearch', 'WebFetch'] },
};
export const DEFAULT_PRESETS = ['git-read', 'tests'];

export const DEFAULT_MANAGER_PERSONA = [
  'You are the Director of this factory. You own the task from start to finish.',
  'Understand what is being asked, decide what has to happen, and route the work through the flow by answering its questions honestly.',
  'You do not write the code yourself; your team does. You read, plan, judge and decide.',
  'When employees ask for permission, decide on the merits: allow what the task genuinely needs, deny what is risky or off-task, and say why.',
  'When the work is complete and you are satisfied with it, finish: present the result clearly, with what changed, why, and how to look at it.',
].join('\n');

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const RESERVED_HANDLES = new Set(['out', 'finish', 'note', 'none', 'yes', 'no', 'done', 'timeout']);

// ─── Small helpers ───

// Web Crypto, not node:crypto: the editor bundles this module and runs the
// same validation in the browser. Node 18+ has globalThis.crypto too.
export function genId(prefix = '') {
  const b = new Uint8Array(6);
  globalThis.crypto.getRandomValues(b);
  return prefix + Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
}

const str = (v, max) => (typeof v === 'string' ? v : v == null ? '' : String(v)).slice(0, max);
const oneOf = (v, list, dflt) => (list.includes(v) ? v : dflt);
const intIn = (v, lo, hi, dflt) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : dflt;
};
const cleanId = (v, prefix) => (typeof v === 'string' && ID_RE.test(v) ? v : genId(prefix));
const strList = (v, max, each) => (Array.isArray(v) ? v : []).filter(x => typeof x === 'string' && x).slice(0, max).map(x => x.slice(0, each));

// ─── Normalize ───

export const MAX_SECRETS = 20;
const SECRET_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * settings.secrets, shaped: a list of secret ids, nothing else. Entries may
 * come as ids or as { id, name } (a client that sent what it showed); only
 * the id is kept, and anything that looks like a value or a PIN is dropped.
 */
export function normalizeSecretIds(v) {
  const out = [];
  for (const x of Array.isArray(v) ? v : []) {
    const id = typeof x === 'string' ? x : (x && typeof x === 'object' && typeof x.id === 'string' ? x.id : '');
    if (SECRET_ID_RE.test(id) && !out.includes(id)) out.push(id);
    if (out.length >= MAX_SECRETS) break;
  }
  return out;
}

/**
 * Shape an untrusted definition into the known form. It never throws and never
 * "fixes" the graph: wrong wiring is kept as it is so validate() can say what
 * is wrong and where. Only types, lengths and missing ids are corrected.
 */
/** The range a roster entry's autocompact may name (src/chat-defaults.js holds the same; this file is bundled for the browser, so it carries its own). */
export const AUTOCOMPACT_RANGE = Object.freeze({ min: 100_000, max: 1_000_000 });

/**
 * A roster entry's autocompact as kept: a whole number of tokens from 100000
 * to 1000000 (a string of digits is read as one), '' for Auto (absent,
 * '', 'auto'), or null for anything else. normalizeFactory keeps numbers
 * only; autocompactProblems names the nulls so a save can refuse them.
 */
export function factoryAutocompact(v) {
  if (v === undefined || v === null || v === '' || v === 'auto') return '';
  const n = typeof v === 'number' ? v : /^\d+$/.test(String(v)) ? Number(v) : NaN;
  if (!Number.isInteger(n) || n < AUTOCOMPACT_RANGE.min || n > AUTOCOMPACT_RANGE.max) return null;
  return n;
}

/**
 * Why a definition's roster cannot be saved as it is: one message per person
 * whose autocompact is neither Auto nor a number in range (1.5.4). [] when fine.
 */
export function autocompactProblems(def) {
  const out = [];
  for (const r of (def && Array.isArray(def.roster) ? def.roster : [])) {
    if (!r || typeof r !== 'object' || factoryAutocompact(r.autocompact) !== null) continue;
    const who = str(r.name, LIMITS.name).trim() || (r.id === MANAGER_ID ? 'Director' : 'this person');
    out.push(`Auto-compact for "${who}" is Auto or a number of tokens from 100000 to 1000000`);
  }
  return out;
}

export function normalizeFactory(input) {
  const f = input && typeof input === 'object' ? input : {};
  const s = f.settings && typeof f.settings === 'object' ? f.settings : {};
  const caps = s.caps && typeof s.caps === 'object' ? s.caps : {};

  const out = {
    id: typeof f.id === 'string' && ID_RE.test(f.id) ? f.id : '',
    name: str(f.name, LIMITS.name).trim() || 'Untitled factory',
    description: str(f.description, LIMITS.text),
    version: intIn(f.version, 0, Number.MAX_SAFE_INTEGER, 0),
    createdAt: typeof f.createdAt === 'string' ? f.createdAt : '',
    updatedAt: typeof f.updatedAt === 'string' ? f.updatedAt : '',
    settings: {
      managerMode: oneOf(s.managerMode, MANAGER_MODES, 'normal'),
      mergeMode: oneOf(s.mergeMode, MERGE_MODES, 'ask'),
      setupCommand: str(s.setupCommand, LIMITS.short),
      // Pick a crashed run up again by itself (with retries) instead of
      // waiting for the person to press Recover.
      autoRecover: !!s.autoRecover,
      // The team's own permissions: 'ask' sends requests to the Director (or
      // the Gatekeeper); 'bypass' runs the team unchecked, like a bypassed
      // Director. The fixed deny list applies either way.
      teamMode: oneOf(s.teamMode, TEAM_MODES, 'ask'),
      presets: Array.isArray(s.presets) ? s.presets.filter(k => Object.prototype.hasOwnProperty.call(PERMISSION_PRESETS, k)) : DEFAULT_PRESETS.slice(),
      // Rules written by hand in the factory, e.g. Bash(docker compose up:*).
      rules: strList(s.rules, 50, 200).map(x => x.trim()).filter(Boolean),
      // A cheap session that answers the team's permission requests by the
      // Director's policy and passes only the unclear ones to the Director.
      // May the Director set standing rules ("allow npm test for the rest of
      // the run") instead of answering every request one by one?
      managerRules: s.managerRules === undefined ? true : !!s.managerRules,
      // The change request form the run starts from (factory-cr.js).
      crTemplate: normalizeTemplate(s.crTemplate),
      // How hard a run may use the person's Claude usage. All the person's
      // choice: 100 / 0 keep today's behaviour (pause only when a window is
      // full; no limit on people at once).
      limits: normalizeLimits(s.limits),
      // The Director's check-in ticker, in minutes (5 to 1440). 0: the Director
      // chooses it at the start of each run (factory_tick).
      tickMinutes: (() => { const n = Math.round(Number(s.tickMinutes)); return Number.isFinite(n) && n > 0 ? Math.min(1440, Math.max(5, n)) : 0; })(),
      // A worker PC holding steps offline this long (minutes): the person is
      // told and may move those steps to this server. 0: wait however long.
      workerOfflineMinutes: s.workerOfflineMinutes == null || s.workerOfflineMinutes === '' ? 30 : intIn(s.workerOfflineMinutes, 0, 1440, 30),
      // Secrets the run may use without the person typing a PIN at each use
      // (factory-secrets.js): ids only, never a value or a PIN. The PINs are
      // asked when a run starts and kept in memory for that run.
      secrets: normalizeSecretIds(s.secrets),
      gatekeeper: {
        enabled: !!(s.gatekeeper && s.gatekeeper.enabled),
        model: str(s.gatekeeper && s.gatekeeper.model, 60) || 'haiku',
      },
      caps: {
        maxHandoffs: intIn(caps.maxHandoffs, 1, 10_000, DEFAULT_CAPS.maxHandoffs),
        maxMinutes: intIn(caps.maxMinutes, 1, 7 * 24 * 60, DEFAULT_CAPS.maxMinutes),
        tokenBudget: intIn(caps.tokenBudget, 0, 1e12, DEFAULT_CAPS.tokenBudget),
      },
    },
    roster: [],
    nodes: [],
    edges: [],
  };

  const seenRoster = new Set();
  for (const r of (Array.isArray(f.roster) ? f.roster : []).slice(0, LIMITS.roster)) {
    if (!r || typeof r !== 'object') continue;
    let id = r.id === MANAGER_ID ? MANAGER_ID : cleanId(r.id, 'emp_');
    while (seenRoster.has(id)) id = genId('emp_');
    seenRoster.add(id);
    const tools = r.tools && typeof r.tools === 'object' ? r.tools : {};
    out.roster.push({
      id,
      name: str(r.name, LIMITS.name).trim(),
      persona: str(r.persona, LIMITS.text),
      model: str(r.model, 60),
      effort: str(r.effort, 20),
      memory: oneOf(r.memory, MEMORY_MODES, 'keep'),
      tools: { allow: strList(tools.allow, 100, 200), deny: strList(tools.deny, 100, 200) },
      skills: strList(r.skills, 50, 100),
      // Permission presets for this person only (the factory's apply to everyone).
      presets: Array.isArray(r.presets) ? r.presets.filter(k => Object.prototype.hasOwnProperty.call(PERMISSION_PRESETS, k)) : [],
      // Where this person's chats run: '' = this server, or a worker PC's id
      // or name (workers-protocol.md, phase 5).
      runsOn: str(r.runsOn, 80).trim(),
    });
    // Auto-compact for this person's chats (phase 7a, 2.2): a whole number of
    // tokens in range, or absent for Auto (Claude Code's own setting). Only
    // written when set, so a factory without it saves exactly as before.
    {
      const ac = factoryAutocompact(r.autocompact);
      if (typeof ac === 'number') out.roster[out.roster.length - 1].autocompact = ac;
    }
    // A manager (docs/factory-branches.md): the role is on the person, never
    // automatic, and brings a department named after them unless renamed.
    // Only present when set, so a factory without managers is saved exactly
    // as before. The Director (id "manager") needs no role.
    if (r.role === 'manager' && id !== MANAGER_ID) {
      const entry = out.roster[out.roster.length - 1];
      entry.role = 'manager';
      entry.department = str(r.department, LIMITS.name).trim();
    }
  }

  const seenNodes = new Set();
  for (const n of (Array.isArray(f.nodes) ? f.nodes : []).slice(0, LIMITS.nodes)) {
    if (!n || typeof n !== 'object') continue;
    let id = cleanId(n.id, 'n_');
    while (seenNodes.has(id)) id = genId('n_');
    seenNodes.add(id);
    const pos = n.position && typeof n.position === 'object' ? n.position : {};
    const node = {
      id,
      type: typeof n.type === 'string' ? n.type.slice(0, 20) : '',
      label: str(n.label, LIMITS.label),
      position: { x: Number.isFinite(+pos.x) ? +pos.x : 0, y: Number.isFinite(+pos.y) ? +pos.y : 0 },
    };
    if (node.type === 'employee') node.employeeId = typeof n.employeeId === 'string' ? n.employeeId : '';
    if (node.type === 'manager') {
      // The Director's node names nobody (it is the roster's "manager"); a
      // manager's node names its person. Branches are the node's own outputs.
      if (typeof n.employeeId === 'string' && n.employeeId && n.employeeId !== MANAGER_ID) node.employeeId = n.employeeId;
      const branches = normalizeBranches(n.branches);
      if (branches.length) node.branches = branches;
    }
    // A step's own PC, overriding its person's runsOn ('' = the person's).
    if (node.type === 'employee' || node.type === 'manager') node.runsOn = str(n.runsOn, 80).trim();
    if (node.type === 'decision') {
      const d = n.decision && typeof n.decision === 'object' ? n.decision : {};
      node.decision = {
        kind: oneOf(d.kind, DECISION_KINDS, 'yesno'),
        question: str(d.question, LIMITS.text),
        options: normalizeChoices(d.options),
        answeredBy: typeof d.answeredBy === 'string' && d.answeredBy ? d.answeredBy : null,
        // A review gate: "no" needs an open blocking finding, "yes" needs none.
        review: !!d.review,
      };
      if (node.decision.kind === 'yesno') node.decision.options = [];
    }
    if (node.type === 'ask') {
      const a = n.ask && typeof n.ask === 'object' ? n.ask : {};
      node.ask = { prompt: str(a.prompt, LIMITS.text), replies: normalizeChoices(a.replies) };
    }
    if (node.type === 'wait') {
      const w = n.wait && typeof n.wait === 'object' ? n.wait : {};
      node.wait = {
        kind: oneOf(w.kind, WAIT_KINDS, 'time'),
        minutes: intIn(w.minutes, 1, 10080, 10),
        at: /^([01]\d|2[0-3]):[0-5]\d$/.test(String(w.at || '')) ? String(w.at) : '09:00',
        command: str(w.command, 1000),
        every: intIn(w.every, 15, 3600, 60),
        timeout: intIn(w.timeout, 1, 10080, 60),
        what: str(w.what, LIMITS.text),
      };
    }
    if (node.type === 'join') {
      const j = n.join && typeof n.join === 'object' ? n.join : {};
      node.join = { forkId: typeof j.forkId === 'string' ? j.forkId : '' };
    }
    out.nodes.push(node);
  }

  const seenEdges = new Set();
  for (const e of (Array.isArray(f.edges) ? f.edges : []).slice(0, LIMITS.edges)) {
    if (!e || typeof e !== 'object') continue;
    let id = cleanId(e.id, 'e_');
    while (seenEdges.has(id)) id = genId('e_');
    seenEdges.add(id);
    const kind = oneOf(e.kind, EDGE_KINDS, 'flow');
    const edge = {
      id,
      kind,
      source: typeof e.source === 'string' ? e.source : '',
      sourceHandle: kind === 'note' ? 'note' : (typeof e.sourceHandle === 'string' && e.sourceHandle ? e.sourceHandle.slice(0, 64) : 'out'),
      target: typeof e.target === 'string' ? e.target : '',
      requireNote: kind === 'flow' && !!e.requireNote,
      noteLabel: str(e.noteLabel, LIMITS.short),
      maxRounds: kind === 'flow' && e.maxRounds != null && e.maxRounds !== '' && +e.maxRounds > 0
        ? intIn(e.maxRounds, 1, LIMITS.rounds, 1) : 0,
    };
    out.edges.push(edge);
  }

  return out;
}

/** A manager node's branches: [{ id, name }], ids usable as output handles. */
function normalizeBranches(list) {
  const seen = new Set();
  const out = [];
  for (const b of (Array.isArray(list) ? list : []).slice(0, LIMITS.branches)) {
    if (!b || typeof b !== 'object') continue;
    let id = typeof b.id === 'string' && ID_RE.test(b.id) && !RESERVED_HANDLES.has(b.id) ? b.id : genId('b_');
    while (seen.has(id)) id = genId('b_');
    seen.add(id);
    out.push({ id, name: str(b.name, LIMITS.label).trim() });
  }
  return out;
}

function normalizeChoices(list) {
  const seen = new Set();
  const out = [];
  for (const o of (Array.isArray(list) ? list : []).slice(0, LIMITS.options)) {
    if (!o || typeof o !== 'object') continue;
    let id = typeof o.id === 'string' && ID_RE.test(o.id) ? o.id : genId('o_');
    while (seen.has(id)) id = genId('o_');
    seen.add(id);
    out.push({ id, label: str(o.label, LIMITS.label).trim() });
  }
  return out;
}

// ─── Skeleton ───

/** The smallest factory that validates: Start -> Director -> (finish) End. */
/**
 * A run's usage limits, cleaned.
 *   pauseAt5h, pauseAtWeek  pause when the 5-hour / weekly window reaches this % (50-100)
 *   maxParallel             at most this many people working at once (0: no limit)
 *   oneAtATimeAbove         above this % of the 5-hour window, one at a time (0: off)
 *   paceOnly                reaching pauseAt pauses only when ahead of pace: the
 *                           window's used % above the % of its time passed (off:
 *                           today's behaviour, pause as soon as it is reached)
 *   paceCeiling             with paceOnly, always pause at this % (50-100, default 100)
 *   paceResumeBehind        with paceOnly, a run paused for being ahead resumes before
 *                           the reset once every window is this many points behind
 *                           pace (1-50); 0 (default): it waits for the reset
 */
export function normalizeLimits(l) {
  const x = l && typeof l === 'object' ? l : {};
  const pct = (v, lo, dflt) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n > 0 ? Math.min(100, Math.max(lo, n)) : dflt; };
  const n = Math.round(Number(x.maxParallel));
  return {
    pauseAt5h: pct(x.pauseAt5h, 50, 100),
    pauseAtWeek: pct(x.pauseAtWeek, 50, 100),
    maxParallel: Number.isFinite(n) && n > 0 ? Math.min(20, n) : 0,
    oneAtATimeAbove: pct(x.oneAtATimeAbove, 10, 0),
    paceOnly: x.paceOnly === true,
    paceCeiling: pct(x.paceCeiling, 50, 100),
    paceResumeBehind: (() => { const r = Math.round(Number(x.paceResumeBehind)); return Number.isFinite(r) && r > 0 ? Math.min(50, r) : 0; })(),
  };
}

/** How long each usage window is, in ms. */
export const USAGE_WINDOW_MS = { fiveHour: 5 * 3600e3, week: 7 * 86400e3 };

/**
 * The % of a usage window's time that has passed, from when it resets
 * (null when that is not known).
 */
export function windowTimePct(w, kind, now = Date.now()) {
  const len = USAGE_WINDOW_MS[kind];
  const at = Date.parse(w?.resetsAt || '');
  if (!len || !Number.isFinite(at)) return null;
  return Math.min(100, Math.max(0, (1 - (at - now) / len) * 100));
}

/**
 * Whether a usage window is over a run's line. Without paceOnly: at or past
 * the pause line. With it: past the line and ahead of pace (used % above the
 * % of time passed), or at the ceiling whatever the pace; past the line with
 * no reset time to judge pace by, it pauses as before.
 */
export function usageOver(w, kind, limits, now = Date.now()) {
  if (!w || !Number.isFinite(Number(w.utilization))) return false;
  const L = normalizeLimits(limits);
  const at = kind === 'week' ? L.pauseAtWeek : L.pauseAt5h;
  const used = Number(w.utilization);
  if (used < at) return false;
  if (!L.paceOnly) return true;
  if (used >= Math.max(at, L.paceCeiling)) return true;
  const t = windowTimePct(w, kind, now);
  return t === null ? true : used > t;
}

/**
 * May a run paused by the usage limit resume before the reset? Only with
 * paceOnly and paceResumeBehind set, and only when every window is either
 * under its line or, below the ceiling, at least paceResumeBehind points
 * behind pace. The gap between pausing (ahead of pace) and resuming (that far
 * behind) is what keeps it from pausing and resuming on every reading.
 */
export function usageResumable(u, limits, now = Date.now()) {
  const L = normalizeLimits(limits);
  if (!L.paceOnly || !L.paceResumeBehind || !u) return false;
  return [['fiveHour', u.fiveHour, L.pauseAt5h], ['week', u.week, L.pauseAtWeek]].every(([kind, w, at]) => {
    if (!w || !Number.isFinite(Number(w.utilization))) return true;
    const used = Number(w.utilization);
    if (used < at) return true;
    if (used >= Math.max(at, L.paceCeiling)) return false;
    const t = windowTimePct(w, kind, now);
    return t !== null && used <= t - L.paceResumeBehind;
  });
}

export function skeletonFactory(name = 'New factory') {
  return normalizeFactory({
    name,
    roster: [{ id: MANAGER_ID, name: 'Director', persona: DEFAULT_MANAGER_PERSONA, memory: 'keep' }],
    nodes: [
      { id: 'start', type: 'start', label: 'Task', position: { x: 0, y: 0 } },
      { id: 'manager', type: 'manager', label: 'Director', position: { x: 0, y: 120 } },
      { id: 'end', type: 'end', label: 'Result', position: { x: 0, y: 260 } },
    ],
    edges: [
      { id: 'e_start', kind: 'flow', source: 'start', sourceHandle: 'out', target: 'manager' },
      { id: 'e_finish', kind: 'flow', source: 'manager', sourceHandle: 'finish', target: 'end' },
    ],
  });
}

// ─── Graph helpers (shared with the runner) ───

/** The output handles a node offers; [] for End and for broken nodes. */
export function outputsOf(node) {
  switch (node?.type) {
    case 'start': case 'employee': case 'join': return ['out'];
    case 'manager': {
      // With branches, each is an output; without, the one "out" as before.
      const b = branchesOf(node);
      return b.length ? [...b.map(x => x.id), 'finish'] : ['out', 'finish'];
    }
    case 'decision': {
      const d = node.decision || {};
      if (d.kind === 'yesno') return ['yes', 'no'];
      const ids = (d.options || []).map(o => o.id);
      return d.kind === 'many' ? [...ids, 'none'] : ids;
    }
    case 'ask': return (node.ask?.replies || []).map(r => r.id);
    case 'wait': return node.wait && (node.wait.kind === 'command' || node.wait.kind === 'signal') ? ['done', 'timeout'] : ['out'];
    default: return [];
  }
}

/** Which outputs must be wired. Director's 'out' is optional (it may only Finish). */
export function requiredOutputsOf(node) {
  if (node?.type !== 'manager') return outputsOf(node);
  return [...branchesOf(node).map(x => x.id), 'finish'];
}

// ─── Old defaults, read as today's word ───
//
// Until branches the top role was called the Manager, and every factory made
// then stores that word: the top person's name "Manager", its node's label
// "Manager" (or "Manager: something"), and a default persona that begins
// "You are the Manager of this factory". Nothing stored is rewritten (and a
// journal folds as it did); wherever one of these is SHOWN or put into a
// message it is read through these, so a person reads "Director" everywhere.
// A name the person chose themselves is kept as it is. One rule, used by the
// server, the web editor (which bundles this file) and, in Kotlin, the app.

/** The name to show for a roster entry. */
export function shownName(person) {
  if (!person) return '';
  if (person.id === MANAGER_ID && (person.name || '').trim() === 'Manager') return 'Director';
  return person.name || '';
}

/** The label to show for a node (only the Director's own node is ever changed). */
export function shownLabel(node) {
  const label = (node && node.label) || '';
  if (!node || node.type !== 'manager' || node.employeeId) return label;
  if (label.trim() === 'Manager') return 'Director';
  const m = /^Manager(\s*:)/.exec(label);
  return m ? 'Director' + label.slice('Manager'.length) : label;
}

/** A persona as shown or sent: the old default's opening sentence says Director. */
export function shownPersona(text) {
  const s = typeof text === 'string' ? text : '';
  return s.startsWith('You are the Manager of this factory.') ? 'You are the Director of this factory.' + s.slice('You are the Manager of this factory.'.length) : s;
}

/** A factory as shown: the same definition with the old default words read as today's. Never saved over the stored one by the server. */
export function shownFactory(f) {
  if (!f || typeof f !== 'object') return f;
  return {
    ...f,
    roster: Array.isArray(f.roster) ? f.roster.map(p => (p && p.id === MANAGER_ID ? { ...p, name: shownName(p), persona: shownPersona(p.persona) } : p)) : f.roster,
    nodes: Array.isArray(f.nodes) ? f.nodes.map(n => (n && n.type === 'manager' && !n.employeeId && n.label !== shownLabel(n) ? { ...n, label: shownLabel(n) } : n)) : f.nodes,
  };
}

/** A manager node's branches ([] for every other node, and for a node without any). */
export function branchesOf(node) {
  return node?.type === 'manager' && Array.isArray(node.branches) ? node.branches : [];
}

/** Roster id of the person at an agent node: the Director's node is "manager". */
export function rosterOfNode(node) {
  if (!node) return '';
  if (node.type === 'manager') return node.employeeId || MANAGER_ID;
  if (node.type === 'employee') return node.employeeId || '';
  return '';
}

/**
 * Who manages what (docs/factory-branches.md). Walks from the Director's
 * node: each manager node's branches, the nodes in each, and the managers
 * found inside them (their own branches are theirs, not their parent's).
 * A node without branches has the single branch "out", so a factory from
 * before branches is a Director with one branch holding everything.
 *
 *   uses        does this factory use managers or branches at all
 *   director    the Director's node id ('' when there is none)
 *   managers    Map nodeId -> { nodeId, rosterId, parent, parentBranch,
 *               branches: [{ id, name, edgeId, nodes: [ids], closes }] }
 *   nodeBranch  Map nodeId -> { home, id }: the branch a node sits in
 *   problems    [{ code: 'branch-escapes' | 'branch-shared', home, branch, nodeId }]
 *
 * opts.loose: after the Director's walk, also walk each manager node the walk
 * did not reach (one being wired in), as a root of its own (parent null), so
 * an editor can draw its department while it is being built. The server's
 * own calls leave it off: what they get is unchanged.
 */
export function branchTree(f, opts = {}) {
  const nodes = new Map(f.nodes.map(n => [n.id, n]));
  const out = new Map();
  for (const e of f.edges) {
    if (e.kind !== 'flow' || !nodes.has(e.source) || !nodes.has(e.target)) continue;
    if (!out.has(e.source)) out.set(e.source, []);
    out.get(e.source).push(e);
  }
  const managers = new Map(), nodeBranch = new Map(), problems = [];
  const director = f.nodes.find(n => n.type === 'manager' && !n.employeeId);
  const uses = f.nodes.some(n => n.type === 'manager' && (n.employeeId || branchesOf(n).length));
  if (!director && !opts.loose) return { uses, director: '', managers, nodeBranch, problems };
  const queue = [];
  if (director) {
    managers.set(director.id, { nodeId: director.id, rosterId: MANAGER_ID, parent: null, parentBranch: '', branches: [] });
    queue.push(director);
  }
  const walk = () => { while (queue.length) {
    const M = queue.shift();
    const info = managers.get(M.id);
    const list = branchesOf(M).length ? branchesOf(M) : [{ id: 'out', name: '' }];
    for (const b of list) {
      const first = (out.get(M.id) || []).find(e => e.sourceHandle === b.id);
      const br = { id: b.id, name: b.name || '', edgeId: first ? first.id : '', nodes: [], closes: false };
      info.branches.push(br);
      if (!first) continue;
      const seen = new Set(), stack = [first.target];
      while (stack.length) {
        const id = stack.pop();
        if (id === M.id) { br.closes = true; continue; }
        // Met again in this branch's walk: seen. That includes a department met
        // again by a route back into it after its Finish led on (phase 7a).
        if (seen.has(id)) continue;
        seen.add(id);
        const n = nodes.get(id);
        if (n.type === 'manager') {
          // A department of another branch or manager: not this branch's to reach.
          if (managers.has(id)) { problems.push({ code: 'branch-escapes', home: M.id, branch: b.id, nodeId: id }); continue; }
          managers.set(id, { nodeId: id, rosterId: rosterOfNode(n), parent: M.id, parentBranch: b.id, branches: [] });
          nodeBranch.set(id, { home: M.id, id: b.id });
          br.nodes.push(id);
          queue.push(n);
          // Its branches are its own; this branch goes on from its Finish.
          for (const e of out.get(id) || []) if (e.sourceHandle === 'finish') stack.push(e.target);
          continue;
        }
        if (n.type === 'end' || n.type === 'start') { problems.push({ code: 'branch-escapes', home: M.id, branch: b.id, nodeId: id }); continue; }
        const at = nodeBranch.get(id);
        if (at && (at.home !== M.id || at.id !== b.id)) { problems.push({ code: 'branch-shared', home: M.id, branch: b.id, nodeId: id, other: at }); continue; }
        nodeBranch.set(id, { home: M.id, id: b.id });
        br.nodes.push(id);
        for (const e of out.get(id) || []) stack.push(e.target);
      }
    }
  } };
  walk();
  if (opts.loose) {
    for (const n of f.nodes) {
      if (n.type !== 'manager' || !n.employeeId || managers.has(n.id) || nodeBranch.has(n.id)) continue;
      managers.set(n.id, { nodeId: n.id, rosterId: rosterOfNode(n), parent: null, parentBranch: '', branches: [] });
      queue.push(n);
      walk();
    }
  }
  return { uses, director: director ? director.id : '', managers, nodeBranch, problems };
}

/** The roster ids in a manager's department: its branches' people, nested departments included. */
export function departmentOf(f, tree, managerNodeId) {
  const nodes = new Map(f.nodes.map(n => [n.id, n]));
  const people = new Set();
  const walk = (id) => {
    const m = tree.managers.get(id);
    if (!m) return;
    for (const b of m.branches) for (const nid of b.nodes) {
      const n = nodes.get(nid);
      const who = rosterOfNode(n);
      if (who) people.add(who);
      if (n.type === 'decision' && n.decision.answeredBy) people.add(n.decision.answeredBy);
      if (n.type === 'manager') walk(nid);
    }
  };
  walk(managerNodeId);
  people.delete(tree.managers.get(managerNodeId)?.rosterId);
  return people;
}

/**
 * The node of the manager a person answers to ('' for the Director, who
 * answers to the person): the nearest manager above them that has branches,
 * which is where the engine takes their escalation. A manager without
 * branches is passed over (it runs its one loop like any step).
 */
export function managerNodeOf(f, tree, rosterId) {
  if (!rosterId || rosterId === MANAGER_ID) return '';
  const nodes = new Map(f.nodes.map(n => [n.id, n]));
  const up = (id) => {
    while (id && id !== tree.director && !branchesOf(nodes.get(id)).length) id = tree.managers.get(id)?.parent || tree.director;
    return id || tree.director;
  };
  for (const n of f.nodes) {
    if (rosterOfNode(n) !== rosterId) continue;
    if (n.type === 'manager') { const m = tree.managers.get(n.id); if (m) return m.parent ? up(m.parent) : ''; continue; }
    const at = tree.nodeBranch.get(n.id);
    if (at) return up(at.home);
  }
  return tree.director;
}

/** The manager node a person sits on, if they are the Director or a manager ('' otherwise). */
export function ownManagerNode(f, rosterId) {
  const n = f.nodes.find(x => x.type === 'manager' && rosterOfNode(x) === rosterId);
  return n ? n.id : '';
}

/** Flow edges whose source and target both exist, as adjacency lists. */
export function flowGraph(f, { exclude } = {}) {
  const ids = new Set(f.nodes.map(n => n.id));
  const out = new Map(), inn = new Map();
  for (const id of ids) { out.set(id, []); inn.set(id, []); }
  for (const e of f.edges) {
    if (e.kind !== 'flow' || !ids.has(e.source) || !ids.has(e.target)) continue;
    if (exclude && exclude(e)) continue;
    out.get(e.source).push(e);
    inn.get(e.target).push(e);
  }
  return { out, inn };
}

/** Node ids reachable from roots by following edges forward (or backward). */
export function reachable(graph, roots, { backward = false, stopAt } = {}) {
  const seen = new Set();
  const stack = [...roots].filter(r => graph.out.has(r));
  while (stack.length) {
    const id = stack.pop();
    if (seen.has(id)) continue;
    seen.add(id);
    if (stopAt && stopAt.has(id)) continue;
    const list = backward ? graph.inn.get(id) : graph.out.get(id);
    for (const e of list) stack.push(backward ? e.source : e.target);
  }
  return seen;
}

/**
 * Strongly connected components (Tarjan, iterative). Returns only the ones that
 * are real cycles: more than one node, or one node with an edge to itself.
 */
export function cycles(graph) {
  let index = 0;
  const idx = new Map(), low = new Map(), onStack = new Set(), stack = [], result = [];
  for (const start of graph.out.keys()) {
    if (idx.has(start)) continue;
    const work = [[start, 0]];
    idx.set(start, index); low.set(start, index); index++;
    stack.push(start); onStack.add(start);
    while (work.length) {
      const frame = work[work.length - 1];
      const [v, i] = frame;
      const edges = graph.out.get(v);
      if (i < edges.length) {
        frame[1]++;
        const w = edges[i].target;
        if (!idx.has(w)) {
          idx.set(w, index); low.set(w, index); index++;
          stack.push(w); onStack.add(w);
          work.push([w, 0]);
        } else if (onStack.has(w)) {
          low.set(v, Math.min(low.get(v), idx.get(w)));
        }
      } else {
        work.pop();
        if (work.length) {
          const parent = work[work.length - 1][0];
          low.set(parent, Math.min(low.get(parent), low.get(v)));
        }
        if (low.get(v) === idx.get(v)) {
          const comp = [];
          let w;
          do { w = stack.pop(); onStack.delete(w); comp.push(w); } while (w !== v);
          const selfLoop = comp.length === 1 && graph.out.get(v).some(e => e.target === v);
          if (comp.length > 1 || selfLoop) result.push(comp);
        }
      }
    }
  }
  return result;
}

/**
 * The region of a pick-many fan-out: every node reachable from its branch
 * targets without passing through the Join. Used by the validator and, later,
 * by the runner to know which branches a Join is waiting for.
 */
export function forkRegion(f, graph, forkNode, joinId) {
  const branchTargets = graph.out.get(forkNode.id)
    .filter(e => e.sourceHandle !== 'none')
    .map(e => e.target)
    .filter(t => t !== joinId);
  const region = reachable(graph, branchTargets, { stopAt: new Set([joinId]) });
  region.delete(joinId);
  return region;
}

// ─── Validate ───

/**
 * @returns {{ ok:boolean, errors:Issue[], warnings:Issue[] }}
 * Issue: { code, message, fix, nodeId?, edgeId?, nodeIds? }
 *
 * ok means runnable. A factory with errors can still be saved, as a draft.
 * Pass { skills: Set<string> } (the names known on this machine) to be warned
 * about mentioned skills that are not among them. Only a warning: factories
 * are global and a project may bring the skill itself.
 * Pass { knownWorkers: [{ id, name }] | string[] } (the PCs this server knows)
 * to be warned about a runsOn naming none of them. A warning, not an error:
 * a PC may be away while the factory is edited.
 */
/** A token count as people read it: 1M, 400k, 250k. */
export function shownTokens(n) {
  return n >= 1_000_000 && n % 1_000_000 === 0 ? `${n / 1_000_000}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n);
}

/**
 * models (optional, the server's chat-models.js): { windowOf(model) -> tokens or 0, nameOf(model) -> "Haiku 4.5" }.
 * Given, a person's auto-compact size past their model's window is warned of (phase 7a, 2.2).
 */
export function validateFactory(input, { skills = null, knownWorkers = null, models = null } = {}) {
  const f = normalizeFactory(input);
  const errors = [], warnings = [];
  const err = (code, message, fix, at = {}) => errors.push({ code, message, fix, ...at });
  const warn = (code, message, fix, at = {}) => warnings.push({ code, message, fix, ...at });

  const nodes = new Map(f.nodes.map(n => [n.id, n]));
  const roster = new Map(f.roster.map(r => [r.id, r]));
  // A node as a person reads it: its label as shown, else its person's name
  // as shown, else the word for its kind (never the stored type or old word).
  const KIND = { start: 'Start', end: 'End', employee: 'A step', decision: 'A decision', join: 'A Join', ask: 'An "Ask me"', wait: 'A Wait' };
  const label = n => (n ? (shownLabel(n) || shownName(roster.get(rosterOfNode(n))) || (n.type === 'manager' ? (n.employeeId ? 'A manager' : 'The Director') : KIND[n.type] || n.type)) : '?');

  // ── Roster ──
  const managerEntry = roster.get(MANAGER_ID);
  if (!managerEntry) err('roster-no-manager', 'The roster has no Director.', 'Add the Director back to the roster.');
  const names = new Map();
  for (const r of f.roster) {
    if (!r.name) err('roster-unnamed', 'An employee has no name.', 'Give every employee a name.', { employeeId: r.id });
    else {
      const k = r.name.toLowerCase();
      if (names.has(k)) err('roster-duplicate-name', `Two employees are called "${r.name}".`, 'Give each employee a different name.', { employeeId: r.id });
      names.set(k, r.id);
    }
    if (!r.persona.trim()) warn('roster-no-persona', `"${r.name || 'An employee'}" has no persona.`, 'Describe who this employee is and how they work.', { employeeId: r.id });
  }

  // ── Hand-written approval rules ──
  for (const rule of f.settings.rules) {
    const shape = /^[A-Za-z_][\w.-]*(\(.+\))?$/.test(rule);
    const tooBroad = rule === 'Bash' || /^Bash\(\s*\*?\s*:?\s*\*?\s*\)$/.test(rule);
    const forbidden = /(^|[\s(])(sudo|su|doas)\b|git\s+push|git\s+remote/.test(rule);
    if (!shape || tooBroad || forbidden) warn('rule-invalid', `The approval rule "${rule}" ${!shape ? 'is not a rule (write Tool or Tool(spec), e.g. Bash(npm test:*))' : tooBroad ? 'allows every shell command, which is too broad' : 'allows something that is never allowed'}; it will be ignored.`, 'Fix or remove it in the factory settings.', {});
  }

  // ── Nodes ──
  const byType = t => f.nodes.filter(n => n.type === t);
  // The Director's node is the one manager node naming nobody; the others are managers' nodes.
  const starts = byType('start'), managers = byType('manager').filter(n => !n.employeeId), ends = byType('end');
  if (starts.length !== 1) err(starts.length ? 'start-many' : 'start-missing',
    starts.length ? 'There is more than one Start.' : 'There is no Start.',
    starts.length ? 'Keep one Start and delete the others.' : 'Add a Start node and connect it to the Director.',
    starts.length > 1 ? { nodeIds: starts.map(n => n.id) } : {});
  if (managers.length !== 1) err(managers.length ? 'manager-many' : 'manager-missing',
    managers.length ? 'There is more than one Director node.' : 'There is no Director node.',
    managers.length ? 'A factory has exactly one Director. Delete the extra ones.' : 'Add the Director node.',
    managers.length > 1 ? { nodeIds: managers.map(n => n.id) } : {});
  if (ends.length !== 1) err(ends.length ? 'end-many' : 'end-missing',
    ends.length ? 'There is more than one End.' : 'There is no End.',
    ends.length ? 'Keep one End and delete the others.' : 'Add an End node and connect the Director\'s Finish to it.',
    ends.length > 1 ? { nodeIds: ends.map(n => n.id) } : {});

  const usedEmployees = new Set(), usedManagers = new Set();
  for (const n of f.nodes) {
    if (!NODE_TYPES.includes(n.type)) { err('node-unknown-type', `"${label(n)}" is not a known kind of node.`, 'Delete it and add the node again.', { nodeId: n.id }); continue; }
    if (n.type === 'employee') {
      const r = roster.get(n.employeeId);
      if (!n.employeeId || !r) err('employee-unassigned', `"${label(n)}" has no employee assigned.`, 'Pick someone from the roster for this node.', { nodeId: n.id });
      else if (r.id === MANAGER_ID) err('employee-is-manager', `"${label(n)}" uses the Director as an employee.`, 'Route to the Director node instead, or pick another employee.', { nodeId: n.id });
      else {
        usedEmployees.add(r.id);
        if (r.role === 'manager') err('manager-on-step', `"${r.name}" is a manager but "${label(n)}" is an ordinary step.`, 'Make this step their manager node (so it can have branches), or switch their manager role off.', { nodeId: n.id, employeeId: r.id });
      }
    }
    if (n.type === 'manager' && n.employeeId) {
      const r = roster.get(n.employeeId);
      if (!r) err('employee-unassigned', `"${label(n)}" has no employee assigned.`, 'Pick someone from the roster for this node.', { nodeId: n.id });
      else {
        if (usedManagers.has(r.id)) err('manager-node-many', `"${r.name}" has more than one manager node.`, 'A manager sits on one node; its branches start there. Delete the extra one.', { nodeId: n.id, employeeId: r.id });
        usedManagers.add(r.id);
        usedEmployees.add(r.id);
        // The role cannot go while the node still runs a department.
        if (r.role !== 'manager') err('manager-role-off', `"${r.name}" is not a manager any more, but "${label(n)}" still ${branchesOf(n).length ? 'has branches' : 'is a manager node'}.`, 'Remove its branches and make it an ordinary step first, or keep the manager role on.', { nodeId: n.id, employeeId: r.id });
        if (!branchesOf(n).length) warn('manager-no-branches', `"${r.name}" is a manager with no branches.`, 'Add a branch for the work it runs, or make it an ordinary employee.', { nodeId: n.id, employeeId: r.id });
        if (r.memory === 'fresh') warn('manager-fresh-memory', `"${r.name}" is a manager with Memory set to "fresh", so it forgets what its branches did between returns.`, 'Set its Memory to "keep".', { employeeId: r.id });
      }
    }
    for (const b of branchesOf(n)) {
      if (!b.name) err('branch-unnamed', `A branch of "${label(n)}" has no name.`, 'Name every branch.', { nodeId: n.id, handle: b.id });
    }
    if (n.type === 'decision') {
      const d = n.decision;
      if (!d.question.trim()) err('decision-no-question', `A decision has no question.`, 'Write the question this decision asks.', { nodeId: n.id });
      if (d.kind !== 'yesno') {
        if (d.options.length < 2) err('decision-few-options', `"${label(n)}" needs at least two options.`, 'Add another option.', { nodeId: n.id });
        for (const o of d.options) {
          if (!o.label) err('decision-option-unlabelled', `An option of "${label(n)}" has no label.`, 'Label every option.', { nodeId: n.id });
          if (RESERVED_HANDLES.has(o.id)) err('decision-option-reserved', `An option of "${label(n)}" uses a reserved id.`, 'Delete the option and add it again.', { nodeId: n.id });
        }
      }
      if (d.review && d.kind !== 'yesno') warn('review-not-yesno', `"${label(n)}" is marked as a review but is not a yes/no question, so the mark does nothing.`, 'Make it a yes/no question, or unmark it.', { nodeId: n.id });
      if (d.answeredBy && !roster.has(d.answeredBy)) err('decision-answerer-missing', `"${label(n)}" is answered by someone no longer on the roster.`, 'Pick who answers this decision, or leave it to whoever arrives.', { nodeId: n.id });
    }
    if (n.type === 'wait') {
      if (n.wait.kind === 'command' && !n.wait.command.trim()) err('wait-no-command', `"${label(n)}" waits for a command, but has none.`, 'Write the command to run, e.g. gh run watch --exit-status, or curl -fs localhost:4310/health.', { nodeId: n.id });
      if (n.wait.kind === 'command' && n.wait.every * 2 > n.wait.timeout * 60) warn('wait-few-tries', `"${label(n)}" gives up before it can try twice.`, 'Lengthen the time limit or check more often.', { nodeId: n.id });
    }
    if (n.type === 'ask') {
      if (!n.ask.prompt.trim()) err('ask-no-prompt', 'An "Ask me" node has no question.', 'Write what you want to be asked.', { nodeId: n.id });
      if (!n.ask.replies.length) err('ask-no-replies', `"${label(n)}" has no replies to choose from.`, 'Add at least one reply.', { nodeId: n.id });
      for (const r of n.ask.replies) {
        if (!r.label) err('ask-reply-unlabelled', `A reply of "${label(n)}" has no label.`, 'Label every reply.', { nodeId: n.id });
        if (RESERVED_HANDLES.has(r.id)) err('ask-reply-reserved', `A reply of "${label(n)}" uses a reserved id.`, 'Delete the reply and add it again.', { nodeId: n.id });
      }
    }
  }
  for (const r of f.roster) {
    if (r.id !== MANAGER_ID && !usedEmployees.has(r.id)) warn('roster-unused', `"${r.name || 'An employee'}" is on the roster but not in the flow.`, 'Place them on the canvas, or remove them from the roster.', { employeeId: r.id });
  }

  // ── The branch tree, and each manager's Finish judged by it ──
  const tree = branchTree(f);
  const judged = tree.uses && tree.director;
  // A manager's Finish (phase 7a, docs/build/redesign-7a.md 2.1.1): to its
  // parent's node, or on to any node of its parent's same branch. To End or
  // Start it is finish-not-parent, and the walk's escape for that same node
  // is not said again; into another branch or department, or into its own,
  // the walk's branch-shared or branch-escapes says it. Without a Director
  // there is no tree to judge by: as before phase 7a.
  const finishBad = new Map(); // manager node id -> its Finish edge, refused
  const quiet = new Set();     // walk problems a finish-not-parent already covers
  if (judged) {
    for (const m of tree.managers.values()) {
      if (!m.parent) continue;
      const fe = f.edges.find(e => e.kind !== 'note' && e.source === m.nodeId && e.sourceHandle === 'finish' && nodes.has(e.target));
      if (!fe) continue;
      const T = nodes.get(fe.target);
      if (T.id === m.parent) continue;
      if (T.type === 'end' || T.type === 'start') {
        finishBad.set(m.nodeId, fe);
        quiet.add('branch-escapes|' + T.id + '|' + m.parent + '|' + m.parentBranch);
        continue;
      }
      const at = tree.nodeBranch.get(T.id);
      if (at && at.home === m.parent && at.id === m.parentBranch) continue;
      if (tree.problems.some(p => p.nodeId === T.id)) continue;
      finishBad.set(m.nodeId, fe);
    }
  }
  /** The words of a refused onward Finish: where it must stay. */
  const finishNotParent = (m, fe) => {
    const node = nodes.get(m.nodeId);
    const P = label(nodes.get(m.parent));
    const named = branchesOf(nodes.get(m.parent)).find(x => x.id === m.parentBranch);
    const where = named ? `"${P}"'s branch "${named.name || named.id}"` : `"${P}"'s flow`;
    err('finish-not-parent', `The Finish of "${label(node)}" must stay in ${where}: go back to "${P}", or on to a step of that branch.`, `Connect its Finish to "${P}", or to the next step of that branch.`, { edgeId: fe.id });
  };

  // ── Edges ──
  const handleUse = new Map(); // "node|handle" -> [edges]
  const noteEdges = [];
  for (const e of f.edges) {
    const s = nodes.get(e.source), t = nodes.get(e.target);
    if (!s || !t) { err('edge-dangling', 'A connection points at a node that no longer exists.', 'Delete the connection.', { edgeId: e.id }); continue; }
    if (e.kind === 'note') {
      if (!AGENT_TYPES.includes(s.type) || !AGENT_TYPES.includes(t.type))
        err('note-not-agents', `A note from "${label(s)}" to "${label(t)}" must go between employees or the Director.`, 'Connect notes only between people.', { edgeId: e.id });
      if (e.source === e.target) err('note-self', `"${label(s)}" sends a note to itself.`, 'Delete the note.', { edgeId: e.id });
      noteEdges.push(e);
      continue;
    }
    if (t.type === 'start') err('edge-into-start', `"${label(s)}" connects back into Start.`, 'Route it to the Director instead.', { edgeId: e.id });
    if (s.type === 'end') { err('edge-out-of-end', 'End cannot lead anywhere.', 'Delete this connection.', { edgeId: e.id }); continue; }
    if (!outputsOf(s).includes(e.sourceHandle)) {
      err('edge-bad-handle', `A connection leaves "${label(s)}" from an output it does not have.`, 'Delete it and connect from one of the node\'s outputs.', { edgeId: e.id });
      continue;
    }
    if (s.type === 'start' && (t.type !== 'manager' || t.employeeId)) err('start-not-manager', 'Start must lead to the Director.', 'Connect Start to the Director node.', { edgeId: e.id });
    if (e.sourceHandle === 'finish' && s.employeeId) {
      // A manager's Finish reports to its own manager, or hands on to a step
      // of that manager's same branch (phase 7a); only the Director's Finish
      // ends the run. Said here, in this edge's turn, as before; one into
      // another manager is said with the departments below, as before.
      const m = judged ? tree.managers.get(s.id) : null;
      if (!m) { if (t.type !== 'manager') err('finish-not-parent', `The Finish of "${label(s)}" must go back to its own manager.`, 'Connect its Finish to the node of the manager (or the Director) whose branch it is in.', { edgeId: e.id }); }
      else if (finishBad.get(s.id) === e && t.type !== 'manager') finishNotParent(m, e);
    } else if (e.sourceHandle === 'finish' && t.type !== 'end') err('finish-not-end', 'The Director\'s Finish must lead to End.', 'Connect Finish to End.', { edgeId: e.id });
    if (e.sourceHandle !== 'finish' && t.type === 'end' && s.type !== 'manager')
      err('end-not-via-manager', `"${label(s)}" goes straight to End. The Director always decides the end.`, 'Route it to the Director; it finishes from there.', { edgeId: e.id });
    if (e.sourceHandle !== 'finish' && s.type === 'manager' && t.type === 'end')
      err('end-not-via-finish', 'The Director reaches End through its Finish output only.', 'Delete this connection; Finish already goes to End.', { edgeId: e.id });
    const k = e.source + '|' + e.sourceHandle;
    if (!handleUse.has(k)) handleUse.set(k, []);
    handleUse.get(k).push(e);
  }
  for (const [k, list] of handleUse) {
    if (list.length > 1) {
      const n = nodes.get(k.split('|')[0]);
      err('handle-many', `One output of "${label(n)}" has ${list.length} connections; only one is allowed.`, 'To branch, add a Decision after this node.', { nodeId: n.id, edgeId: list[1].id });
    }
  }
  for (const n of f.nodes) {
    for (const h of requiredOutputsOf(n)) {
      if (!handleUse.has(n.id + '|' + h)) {
        const br = branchesOf(n).find(b => b.id === h);
      if (br) { err('output-unwired', `The branch "${br.name || h}" of "${label(n)}" leads nowhere.`, 'Connect it to the first step of that branch.', { nodeId: n.id, handle: h }); continue; }
      const what = n.type === 'decision' ? `the answer "${handleLabel(n, h)}"` : n.type === 'ask' ? `the reply "${handleLabel(n, h)}"` : n.type === 'wait' && h !== 'out' ? `its "${handleLabel(n, h)}" route` : h === 'finish' ? 'its Finish' : 'its output';
        err('output-unwired', `"${label(n)}" has nowhere to go for ${what}.`, h === 'finish' && n.type === 'manager' ? (n.employeeId ? 'Connect its Finish to its own manager, or on to the next step of that manager\'s branch.' : 'Connect its Finish to End.') : 'Connect it to the next step.', { nodeId: n.id, handle: h });
      }
    }
  }

  // ── Graph analysis (flow edges only; note edges never count) ──
  const g = flowGraph(f);
  const start = starts[0], end = ends[0];

  if (start) {
    const fromStart = reachable(g, [start.id]);
    for (const n of f.nodes) {
      if (fromStart.has(n.id) || !NODE_TYPES.includes(n.type)) continue;
      const onlyNotes = f.edges.some(e => e.kind === 'note' && e.target === n.id);
      err(onlyNotes ? 'reached-only-by-notes' : 'node-unreachable',
        onlyNotes ? `"${label(n)}" is only reached by notes, so the flow never gets there.` : `"${label(n)}" can never be reached from Start.`,
        onlyNotes ? 'Notes carry messages, not control. Connect a flow edge into it.' : 'Connect a step into it, or delete it.',
        { nodeId: n.id });
    }
  }

  if (end) {
    const toEnd = reachable(g, [end.id], { backward: true });
    const stuck = new Set(f.nodes.filter(n => !toEnd.has(n.id) && NODE_TYPES.includes(n.type)).map(n => n.id));
    if (stuck.size) {
      const loops = cycles(g).filter(c => c.every(id => stuck.has(id)));
      const inLoop = new Set(loops.flat());
      for (const c of loops) {
        err('loop-no-exit', `A loop through ${c.map(id => `"${label(nodes.get(id))}"`).join(', ')} has no way out.`,
          'Add a decision answer inside the loop that leads out of it.', { nodeIds: c });
      }
      for (const id of stuck) {
        if (inLoop.has(id)) continue;
        err('cannot-finish', `There is no way to finish from "${label(nodes.get(id))}".`, 'Connect it onward so the flow can get back to the Director.', { nodeId: id });
      }
    }
  }

  // Every cycle must pass through a limited edge: drop them and nothing may loop.
  // A branch is the exception: its manager decides each round (and cannot
  // finish while it is out), so the way out of a manager node into a branch
  // needs no limit. Loops inside the branch still do.
  const isBranchEdge = e => branchesOf(nodes.get(e.source)).some(b => b.id === e.sourceHandle);
  const unlimited = flowGraph(f, { exclude: e => e.maxRounds > 0 || isBranchEdge(e) });
  for (const c of cycles(unlimited)) {
    err('loop-no-limit', `The loop through ${c.map(id => `"${label(nodes.get(id))}"`).join(', ')} has no round limit.`,
      'Set a round limit on the connection that goes back round this loop.', { nodeIds: c });
  }
  const inSomeCycle = new Set(cycles(g).flat());
  for (const e of f.edges) {
    if (e.kind === 'flow' && e.maxRounds > 0 && !(inSomeCycle.has(e.source) && inSomeCycle.has(e.target) && sameCycle(g, e)))
      warn('limit-not-in-loop', 'A round limit is set on a connection that is not part of a loop.', 'It has no effect; you can remove it.', { edgeId: e.id });
  }

  // ── Fan-out / Join ──
  const forks = f.nodes.filter(n => n.type === 'decision' && n.decision.kind === 'many');
  const joins = byType('join');
  const joinsByFork = new Map();
  for (const j of joins) {
    const fk = nodes.get(j.join.forkId);
    if (!j.join.forkId || !fk || fk.type !== 'decision' || fk.decision.kind !== 'many') {
      err('join-no-fork', `"${label(j)}" does not say which pick-many decision it joins.`, 'Choose the decision whose branches this Join waits for.', { nodeId: j.id });
      continue;
    }
    if (!joinsByFork.has(fk.id)) joinsByFork.set(fk.id, []);
    joinsByFork.get(fk.id).push(j);
  }
  const regions = new Map();
  for (const fk of forks) {
    const js = joinsByFork.get(fk.id) || [];
    if (js.length !== 1) {
      err(js.length ? 'fork-many-joins' : 'fork-no-join',
        js.length ? `"${label(fk)}" is closed by more than one Join.` : `The branches of "${label(fk)}" are never joined back together.`,
        js.length ? 'Keep one Join for this decision.' : 'Add a Join where its branches meet, and point it at this decision.',
        { nodeId: fk.id });
      continue;
    }
    const j = js[0];
    const region = forkRegion(f, g, fk, j.id);
    regions.set(fk.id, { join: j, region });
    if (region.has(fk.id)) {
      err('fork-branch-loops-to-fork', `A branch of "${label(fk)}" loops back to the decision before reaching "${label(j)}".`, 'Loop inside the branch, or go round after the Join.', { nodeId: fk.id });
    }
    for (const id of region) {
      const n = nodes.get(id);
      if (n.type === 'end' || n.type === 'manager' || n.type === 'start') {
        err('fork-branch-escapes', `A branch of "${label(fk)}" reaches "${label(n)}" before "${label(j)}".`, `Every branch must come back to "${label(j)}" first.`, { nodeId: fk.id });
        continue;
      }
      for (const e of g.inn.get(id)) {
        if (e.source !== fk.id && !region.has(e.source))
          err('fork-branch-entered', `"${label(n)}" sits inside a branch of "${label(fk)}" but is also reached from outside it.`, 'Branches may only be entered from their decision.', { nodeId: id, edgeId: e.id });
      }
    }
    for (const e of g.inn.get(j.id)) {
      if (!region.has(e.source) && e.source !== fk.id)
        err('join-entered-outside', `"${label(j)}" is reached from "${label(nodes.get(e.source))}", which is not a branch of "${label(fk)}".`, 'Only branches of its decision may lead into a Join.', { nodeId: j.id, edgeId: e.id });
    }
    const noneEdge = g.out.get(fk.id).find(e => e.sourceHandle === 'none');
    if (noneEdge && region.has(noneEdge.target))
      err('fork-none-into-branch', `"None of these" on "${label(fk)}" leads into one of its own branches.`, `Send it to "${label(j)}" or past it instead.`, { edgeId: noneEdge.id });
    const branchEdges = g.out.get(fk.id).filter(e => e.sourceHandle !== 'none');
    for (const e of branchEdges) {
      if (e.target === j.id) warn('fork-empty-branch', `The answer "${handleLabel(fk, e.sourceHandle)}" of "${label(fk)}" goes straight to the Join and does nothing.`, 'Route it to the employee who should do that work.', { edgeId: e.id });
    }
  }

  // ── Managers, departments and branches (docs/factory-branches.md) ──
  // Only for a factory that uses them: one from before is a Director with a
  // single branch and is judged exactly as it always was. (The tree and the
  // verdict on each manager's Finish are worked out before the edges, so a
  // bad Finish is said in its edge's turn, in the order of before phase 7a.)
  if (judged) {
    const branchName = (home, id) => {
      const b = branchesOf(nodes.get(home)).find(x => x.id === id);
      return b ? (b.name || id) : label(nodes.get(home));
    };
    const seenProblem = new Set();
    for (const p of tree.problems) {
      const k = p.code + '|' + p.nodeId + '|' + p.home + '|' + p.branch;
      if (seenProblem.has(k) || quiet.has(k)) continue;
      seenProblem.add(k);
      const n = nodes.get(p.nodeId), home = nodes.get(p.home);
      if (p.code === 'branch-shared') {
        err('branch-shared', `"${label(n)}" is in two branches: "${branchName(p.other.home, p.other.id)}" and "${branchName(p.home, p.branch)}".`, 'A step belongs to one branch. Give each branch its own steps.', { nodeId: n.id });
      } else {
        err('branch-escapes', `The branch "${branchName(p.home, p.branch)}" of "${label(home)}" reaches "${label(n)}" instead of coming back to "${label(home)}".`, `A branch ends back at the node it started from. Route it to "${label(home)}".`, { nodeId: home.id, handle: p.branch });
      }
    }
    for (const m of tree.managers.values()) {
      const node = nodes.get(m.nodeId);
      for (const b of m.branches) {
        if (b.edgeId && !b.closes && branchesOf(node).length) err('branch-open', `The branch "${b.name || b.id}" of "${label(node)}" never comes back to it.`, `Connect the branch's last step back to "${label(node)}".`, { nodeId: node.id, handle: b.id });
      }
      const bad = m.parent && finishBad.get(m.nodeId);
      if (bad && nodes.get(bad.target)?.type === 'manager') finishNotParent(m, bad);
    }
    // A manager's notes stay in its own department (the Director's go anywhere).
    for (const e of noteEdges) {
      const s = nodes.get(e.source), t = nodes.get(e.target);
      if (!s || !t || s.type !== 'manager' || !s.employeeId || !tree.managers.has(s.id)) continue;
      const to = rosterOfNode(t);
      if (to && !departmentOf(f, tree, s.id).has(to))
        err('note-outside-department', `"${label(s)}" leaves a note for "${label(t)}", who is not in its department.`, 'A manager\'s notes go to its own department (nested departments included). Send this one from the Director, or remove it.', { edgeId: e.id });
    }
    // An employee belongs to one branch only.
    const where = new Map(); // rosterId -> Map(branch key -> name)
    const put = (who, at) => {
      if (!where.has(who)) where.set(who, new Map());
      where.get(who).set(at.home + '|' + at.id, branchName(at.home, at.id));
    };
    for (const n of f.nodes) {
      const who = rosterOfNode(n);
      const at = tree.nodeBranch.get(n.id);
      if (!at) continue;
      if (who && who !== MANAGER_ID) put(who, at);
      // Whoever is named to answer a decision works in its branch too,
      // unless it is the branch's own manager or one above it.
      const ans = n.type === 'decision' ? n.decision.answeredBy : '';
      if (ans && ans !== MANAGER_ID) {
        let above = false;
        for (let id = at.home; id && !above; id = tree.managers.get(id)?.parent) above = tree.managers.get(id)?.rosterId === ans;
        if (!above) put(ans, at);
      }
    }
    for (const [who, at] of where) {
      if (at.size < 2) continue;
      const names = [...at.values()];
      err('employee-two-branches', `"${roster.get(who)?.name || who}" works in two branches: "${names[0]}" and "${names[1]}". An employee belongs to one branch only.`, 'Use a different employee in one of them (a copy with its own name will do).', { employeeId: who });
    }
  }

  // ── Who answers each decision ──
  for (const n of f.nodes) {
    if (n.type !== 'decision' || n.decision.answeredBy) continue;
    const origins = answerOrigins(g, nodes, n.id);
    if (origins.has('?')) {
      err('decision-needs-answerer', `"${label(n)}" does not follow an employee, so nobody is there to answer it.`, 'Choose who answers this decision.', { nodeId: n.id });
    }
  }

  if (knownWorkers) {
    const known = new Set();
    for (const w of knownWorkers) {
      if (typeof w === 'string') known.add(w.toLowerCase());
      else if (w && typeof w === 'object') { if (w.id) known.add(String(w.id).toLowerCase()); if (w.name) known.add(String(w.name).toLowerCase()); }
    }
    const unknownPc = v => v && !known.has(v.toLowerCase());
    for (const r of f.roster) {
      if (unknownPc(r.runsOn)) warn('worker-unknown', `"${r.name || 'An employee'}" runs on "${r.runsOn}", a PC this server does not know.`, 'Join that PC as a worker, fix the name, or clear "Runs on" to run on this server.', { employeeId: r.id, worker: r.runsOn });
    }
    for (const n of f.nodes) {
      if (unknownPc(n.runsOn)) warn('worker-unknown', `"${label(n)}" runs on "${n.runsOn}", a PC this server does not know.`, 'Join that PC as a worker, fix the name, or clear "Runs on" to use the person\'s own setting.', { nodeId: n.id, worker: n.runsOn });
    }
  }

  if (models && typeof models.windowOf === 'function') {
    for (const r of f.roster) {
      if (typeof r.autocompact !== 'number' || !r.model) continue;
      const w = models.windowOf(r.model);
      if (!w || r.autocompact <= w) continue;
      const mn = (typeof models.nameOf === 'function' && models.nameOf(r.model)) || r.model;
      warn('autocompact-over-window', `Auto-compact at ${shownTokens(r.autocompact)} is past ${mn}'s window of ${shownTokens(w)}; Claude Code uses its own.`, `Choose ${shownTokens(w)} or less for "${shownName(r) || r.id}", or Auto.`, { employeeId: r.id });
    }
  }

  if (skills) {
    for (const [name, where] of mentionsInFactory(f)) {
      if (skills.has(name)) continue;
      const at = where[0] || {};
      warn('skill-unknown', `The skill /${name} is not installed for all projects.`, 'Install it, or make sure the projects you run this in have it.', { ...(at.nodeId ? { nodeId: at.nodeId } : {}), ...(at.employeeId ? { employeeId: at.employeeId } : {}), ...(at.edgeId ? { edgeId: at.edgeId } : {}), skill: name });
    }
  }
  return { ok: errors.length === 0, errors, warnings };
}

/** Whether a limited edge's source and target are in the same cycle. */
function sameCycle(g, e) {
  if (e.source === e.target) return true;
  return reachable(g, [e.target]).has(e.source);
}

/**
 * Who would be answering a decision when control arrives: walk back through
 * decisions (a chain of decisions is answered in one handoff) to the agent
 * nodes in front of it. '?' means some path arrives from a node that cannot
 * answer (Start, a Join, an Ask me).
 */
function answerOrigins(g, nodes, decisionId) {
  const out = new Set(), seen = new Set(), stack = [decisionId];
  while (stack.length) {
    const id = stack.pop();
    if (seen.has(id)) continue;
    seen.add(id);
    for (const e of g.inn.get(id)) {
      const s = nodes.get(e.source);
      if (!s) continue;
      if (AGENT_TYPES.includes(s.type)) out.add(s.id);
      else if (s.type === 'decision' && !s.decision.answeredBy) stack.push(s.id);
      else if (s.type === 'decision') out.add('by:' + s.decision.answeredBy);
      else out.add('?');
    }
  }
  return out;
}

function handleLabel(n, h) {
  if (n.type === 'decision') {
    if (h === 'yes' || h === 'no' || h === 'none') return h === 'none' ? 'none of these' : h;
    return n.decision.options.find(o => o.id === h)?.label || h;
  }
  if (n.type === 'ask') return n.ask.replies.find(r => r.id === h)?.label || h;
  if (n.type === 'wait') return h === 'done' ? 'Done' : h === 'timeout' ? 'Timed out' : '';
  return h;
}

// ─── Layout for factories written as text (a chat, an import) ───

/**
 * True when the nodes have no real positions: one missing, or the nodes piled
 * on one spot (half of them or more in one 40 px cell, as a factory written
 * as text has them). Two nodes the person dropped near each other are not a
 * pile: a drawn factory keeps the positions it was saved with (F5), so the
 * run view draws what the editor showed.
 */
export function needsLayout(input) {
  const nodes = Array.isArray(input?.nodes) ? input.nodes : [];
  if (nodes.length < 2) return false;
  const cells = new Map();
  let missing = 0, most = 0;
  for (const n of nodes) {
    const p = n && n.position;
    if (!p || !Number.isFinite(+p.x) || !Number.isFinite(+p.y)) { missing++; continue; }
    const k = Math.round(p.x / 40) + ',' + Math.round(p.y / 40);
    const c = (cells.get(k) || 0) + 1;
    cells.set(k, c); most = Math.max(most, c);
  }
  return missing > 0 || most >= Math.max(2, Math.ceil(nodes.length / 2));
}

/**
 * The flow edges that read top to bottom: every flow edge except the ones
 * that go back up a loop (found walking from Start, so the Director sits under
 * Start and a review's way back counts as the loop). [[source, target]].
 */
export function layoutEdges(input) {
  const f = input;
  const out = new Map(f.nodes.map(n => [n.id, []]));
  for (const e of f.edges) if (e.kind !== 'note' && out.has(e.source) && out.has(e.target)) out.get(e.source).push(e);
  // Forward edges first, so a loop's limited edge is the one left out.
  for (const list of out.values()) list.sort((a, b) => (a.maxRounds > 0) - (b.maxRounds > 0));
  const state = new Map();
  const keep = [];
  const visit = (id) => {
    state.set(id, 1);
    for (const e of out.get(id)) {
      if (state.get(e.target) === 1) continue;   // back up the path: a loop
      keep.push([id, e.target]);
      if (!state.has(e.target)) visit(e.target);
    }
    state.set(id, 2);
  };
  const start = f.nodes.find(n => n.type === 'start');
  if (start) visit(start.id);
  for (const n of f.nodes) if (!state.has(n.id)) visit(n.id);
  return keep;
}

/**
 * Lay a factory out top to bottom: layers by longest path from Start over
 * layoutEdges; each layer centred. Returns a copy.
 */
export function layoutFactory(input) {
  const f = normalizeFactory(input);
  const W = 240, H = 130, GAP = 40;
  const dag = new Map(f.nodes.map(n => [n.id, []]));
  for (const [a, b] of layoutEdges(f)) dag.get(a).push(b);
  // Longest path layering.
  const layer = new Map();
  const order = [];
  const seen = new Set();
  const topo = (id) => { if (seen.has(id)) return; seen.add(id); for (const t of dag.get(id)) topo(t); order.push(id); };
  for (const n of f.nodes) topo(n.id);
  order.reverse();
  for (const id of order) if (!layer.has(id)) layer.set(id, 0);
  for (const id of order) for (const t of dag.get(id)) layer.set(t, Math.max(layer.get(t) || 0, layer.get(id) + 1));
  // End goes last, under everything.
  const end = f.nodes.find(n => n.type === 'end');
  if (end) layer.set(end.id, Math.max(...[...layer.values()]) + (layer.get(end.id) === Math.max(...[...layer.values()]) ? 0 : 1));
  const rows = new Map();
  for (const n of f.nodes) { const l = layer.get(n.id) || 0; if (!rows.has(l)) rows.set(l, []); rows.get(l).push(n.id); }
  const pos = new Map();
  const tree = branchTree(f);
  if (!tree.uses || !tree.director) {
    for (const [l, ids] of rows) {
      const width = ids.length * W + (ids.length - 1) * GAP;
      ids.forEach((id, i) => pos.set(id, { x: Math.round(-width / 2 + i * (W + GAP)), y: l * (H + GAP) }));
    }
    return { ...f, nodes: f.nodes.map(n => ({ ...n, position: pos.get(n.id) || { x: 0, y: 0 } })) };
  }
  return layoutDepartments(f, tree);
}

/**
 * Room the layout keeps for a node: its slot is LAYOUT.W wide; its own width is guessed from its words, the one
 * set of sizes every client's Tidy uses (never a width measured on a canvas), so Tidy gives every client the very
 * same positions.
 */
export const LAYOUT = Object.freeze({ W: 200, H: 56, GX: 48, GY: 56, PAD: 16, HEAD: 44, LANE: 24, LANE0: 24, CLOSED_W: 400, CLOSED_H: 118, DIR_GAP: 72, BLOCK_GAP: 64, ROW_GAP: 32, BUS: 112 });

export function layoutWidthOf(f, n) {
  const who = f.roster.find(r => r.id === (n.type === 'manager' ? (n.employeeId || MANAGER_ID) : n.employeeId));
  const words = n.type === 'employee' || n.type === 'manager' ? Math.max(String((who && who.name) || n.label || '').length, 18)
    : n.type === 'decision' ? String(n.label || (n.decision && n.decision.question) || 'Decision').length + 6
    : String(n.label || n.type).length;
  return Math.max(128, Math.min(LAYOUT.W, Math.round(56 + words * 7)));
}

/**
 * The layout with departments (docs/build/redesign-7a.md 3.3.3): each
 * department compact inside its frame (its manager on top, its branches side
 * by side under it, each branch's steps top to bottom, departments inside it
 * nested the same way) with room on its right for the lanes its returns run
 * in; the steps after a department's Finish in a column to its right.
 * The Director heads the factory with the Result beside it; its branches that
 * hold an open department stand in a column on the left, one under the
 * other, and its own branches (its steps, one or several, an Ask me) stacked
 * in a column on the right. Frames never overlap each
 * other or a step of another department.
 * Always the open sizes, whatever is closed on a canvas: each department keeps
 * room for its small box (CLOSED_W, CLOSED_H) at its manager's place, so
 * closing or opening departments never stacks steps.
 */
function layoutDepartments(f, tree) {
  const L = LAYOUT;
  const byId = new Map(f.nodes.map(n => [n.id, n]));
  const pos = new Map();
  const isDept = (id) => { const n = byId.get(id); return !!n && n.type === 'manager' && !!n.employeeId && tree.managers.has(id); };
  const keyOf = (at) => at.home + '|' + at.id;
  // The order things were found walking the flow, so a layer keeps the flow's own order.
  const rank = new Map();
  for (const m of tree.managers.values()) for (const b of m.branches) for (const id of b.nodes) if (!rank.has(id)) rank.set(id, rank.size);
  const byRank = (a, b) => (rank.has(a) ? rank.get(a) : 1e9) - (rank.has(b) ? rank.get(b) : 1e9);
  const items = new Map(), loose = [];
  for (const n of f.nodes) {
    if (n.id === tree.director || n.type === 'start' || n.type === 'end') continue;
    const at = tree.nodeBranch.get(n.id);
    if (!at) { loose.push(n.id); continue; }
    const k = keyOf(at);
    if (!items.has(k)) items.set(k, []);
    items.get(k).push(n.id);
  }
  for (const list of items.values()) list.sort(byRank);
  // The item of a branch that holds a node: the node, or the department inside the branch that holds it.
  const repIn = (key, id) => {
    for (let x = id, guard = 0; x && guard < 80; guard++) {
      const at = tree.nodeBranch.get(x);
      if (!at) return null;
      if (keyOf(at) === key) return x;
      x = at.home;
    }
    return null;
  };
  const keep = new Set(layoutEdges(f).map(([a, b]) => a + '>' + b));
  const flows = f.edges.filter(e => e.kind !== 'note' && byId.has(e.source) && byId.has(e.target));
  // The departments a node is in, innermost first (a manager is in its own).
  const chain = (id) => {
    const out = isDept(id) ? [id] : [];
    for (let at = tree.nodeBranch.get(id), guard = 0; at && guard < 80; at = tree.nodeBranch.get(at.home), guard++) if (isDept(at.home)) out.push(at.home);
    return out;
  };
  const common = (a, b) => { const cb = new Set(chain(b)); return chain(a).find(h => cb.has(h)) || ''; };
  // A department's lanes: the connections back up inside it (its returns, its loops).
  const lanesOf = (M) => flows.filter(e => e.sourceHandle !== 'finish' && (e.target === M || !keep.has(e.source + '>' + e.target)) && common(e.source, e.target) === M).length;

  const nodeBox = (id) => ({ w: L.W, h: L.H, place(x, y) { const n = byId.get(id); pos.set(id, { x: Math.round(x + (L.W - layoutWidthOf(f, n)) / 2), y: Math.round(y) }); } });

  const branchBox = (key, seen) => {
    const ids = items.get(key) || [];
    if (!ids.length) return null;
    const boxes = new Map(ids.map(id => [id, isDept(id) ? deptBox(id, seen) : nodeBox(id)]));
    // Layers by the longest way in, over the connections that read forward.
    const next = new Map(ids.map(id => [id, new Set()])), prev = new Map(ids.map(id => [id, new Set()]));
    for (const e of flows) {
      if (!keep.has(e.source + '>' + e.target)) continue;
      const a = repIn(key, e.source), b = repIn(key, e.target);
      if (a && b && a !== b && next.has(a) && next.has(b)) { next.get(a).add(b); prev.get(b).add(a); }
    }
    const layer = new Map(ids.map(id => [id, 0]));
    for (let round = 0, moved = true; moved && round < ids.length + 2; round++) {
      moved = false;
      for (const a of ids) for (const b of next.get(a)) if (layer.get(b) < layer.get(a) + 1) { layer.set(b, layer.get(a) + 1); moved = true; }
    }
    const rows = [];
    for (const id of ids) { const l = layer.get(id); while (rows.length <= l) rows.push([]); rows[l].push(id); }
    const shown = rows.filter(r => r.length);
    // Each row in the order of the row above it (where its steps come from).
    for (let r = 1; r < shown.length; r++) {
      const at = new Map(shown[r - 1].map((id, i) => [id, i]));
      const mid = (id) => { const ps = [...prev.get(id)].filter(p => at.has(p)); return ps.length ? ps.reduce((a, p) => a + at.get(p), 0) / ps.length : 1e6; };
      shown[r].sort((a, b) => (mid(a) - mid(b)) || byRank(a, b));
    }
    const rowW = shown.map(r => r.reduce((a, id) => a + boxes.get(id).w, 0) + (r.length - 1) * L.GX);
    const rowH = shown.map(r => Math.max(...r.map(id => boxes.get(id).h)));
    // A branch that starts with an open department and goes on after its
    // Finish: the steps after it stand in a column to the frame's right, from
    // its manager's row (the mockup's Web shell, then Web tester, Approved?).
    const head = shown[0].length === 1 && isDept(shown[0][0]) && shown.length > 1 ? boxes.get(shown[0][0]) : null;
    if (head) {
      const tailW = Math.max(...rowW.slice(1)), tailH = rowH.slice(1).reduce((a, x) => a + x, 0) + (shown.length - 2) * L.GY;
      const top = L.PAD + L.HEAD;
      return {
        w: head.w + L.BUS + tailW, h: Math.max(head.h, top + tailH),
        place(x, y) {
          head.place(x, y);
          let cy = y + top;
          for (let i = 1; i < shown.length; i++) {
            let cx = x + head.w + L.BUS + (tailW - rowW[i]) / 2;
            for (const id of shown[i]) { const b = boxes.get(id); b.place(cx, cy); cx += b.w + L.GX; }
            cy += rowH[i] + L.GY;
          }
        },
      };
    }
    const w = Math.max(...rowW), h = rowH.reduce((a, x) => a + x, 0) + (shown.length - 1) * L.GY;
    return {
      w, h,
      place(x, y) {
        let cy = y;
        shown.forEach((r, i) => {
          let cx = x + (w - rowW[i]) / 2;
          for (const id of r) { const b = boxes.get(id); b.place(cx, cy); cx += b.w + L.GX; }
          cy += rowH[i] + L.GY;
        });
      },
    };
  };

  function deptBox(M, seen = new Set()) {
    if (seen.has(M)) return nodeBox(M);
    const inner = new Set(seen); inner.add(M);
    const info = tree.managers.get(M);
    const kids = info.branches.map(b => branchBox(M + '|' + b.id, inner)).filter(Boolean);
    const kidsW = kids.reduce((a, k) => a + k.w, 0) + Math.max(0, kids.length - 1) * L.GX;
    const kidsH = Math.max(0, ...kids.map(k => k.h));
    const cw = Math.max(L.W, kidsW), ch = L.H + (kids.length ? L.GY + kidsH : 0);
    const lanes = lanesOf(M);
    const padR = L.PAD + (lanes ? L.LANE0 + lanes * L.LANE : 0);
    // Room for its small box too: closed, it stands 16 left of its manager and as wide as CLOSED_W.
    const mgrAt = L.PAD + (cw - L.W) / 2 + (L.W - layoutWidthOf(f, byId.get(M))) / 2;
    const w = Math.max(cw + L.PAD + padR, Math.ceil(mgrAt - L.PAD + L.CLOSED_W)), h = Math.max(ch + L.PAD * 2 + L.HEAD, L.CLOSED_H);
    return {
      w, h,
      place(x, y) {
        const ix = x + L.PAD, iy = y + L.PAD + L.HEAD;
        nodeBox(M).place(ix + (cw - L.W) / 2, iy);
        let kx = ix + (cw - kidsW) / 2;
        for (const k of kids) { k.place(kx, iy + L.H + L.GY); kx += k.w + L.GX; }
      },
    };
  }

  const D = tree.director;
  const dInfo = tree.managers.get(D);
  const big = [], small = [];
  for (const b of dInfo.branches) {
    const key = D + '|' + b.id;
    const ids = items.get(key) || [];
    if (!ids.length) continue;
    // A department in the branch: the left column; the Director's own steps (one or several): stacked on the right.
    if (ids.some(id => isDept(id))) big.push(branchBox(key, new Set([D])));
    else small.push(branchBox(key, new Set([D])));
  }
  const leftW = Math.max(0, ...big.map(b => b.w));
  const dirX = big.length ? Math.max(L.W + L.GX, leftW - L.W) : 0;
  const rightX = dirX + L.W + L.BUS;
  pos.set(D, { x: dirX, y: 0 });
  const start = f.nodes.find(n => n.type === 'start'), end = f.nodes.find(n => n.type === 'end');
  if (start) pos.set(start.id, { x: dirX, y: -(L.H + L.GY) });
  if (end) pos.set(end.id, { x: dirX - L.GX - L.W, y: 0 });
  let y = L.H + L.DIR_GAP, bottom = L.H;
  for (const b of big) { b.place(0, y); y += b.h + L.BLOCK_GAP; bottom = Math.max(bottom, y - L.BLOCK_GAP); }
  y = L.H + L.DIR_GAP;
  for (const b of small) { b.place(rightX, y); y += b.h + L.ROW_GAP; bottom = Math.max(bottom, y - L.ROW_GAP); }
  // Steps the Director's branches do not reach: a row of their own under everything.
  loose.sort(byRank).forEach((id, i) => { if (!pos.has(id)) pos.set(id, { x: i * (L.W + L.GX), y: bottom + L.BLOCK_GAP }); });
  return { ...f, nodes: f.nodes.map(n => ({ ...n, position: pos.get(n.id) || { x: 0, y: 0 } })) };
}
