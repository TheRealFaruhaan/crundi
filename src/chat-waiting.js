// What a chat has stopped for, in words (docs/build/redesign-3.md, 2.4 and D14).
//
// One function, so the chat's "What it waits on" line, the strip chip's tooltip, the phone's bubble and
// the needs-input notification all say the same thing, worked out from the chat's real state and never
// guessed. Kinds come in the order of who must act first; when several hold at once the first one is
// the answer and `more` says how many others there are ("and 2 more" is the client's to write).
//
// The answer: null, or { kind, words, code, target, more }
//   words   the whole line as plain text ("Waiting for you: allow npm test")
//   code    the part of it a client sets in mono ("npm test"), '' when none; it is always the end of
//           `words`, so a client draws words.slice(0, -code.length) then the code
//   target  what tapping it goes to: { entryId } | { plan: true } | { pc } | { taskId } | { resetsAt }
//           | { runId, id } (kind 'factory': a factory Director's run waits on the person, D4)

/** The kinds, in the order of who must act first. */
export const WAITING_KINDS = Object.freeze(['permission', 'question', 'factory', 'plan', 'homepool', 'secret', 'pc', 'task', 'limit']);

const cut = (s, n) => {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
};

/** A permission's tool and its argument: the Bash command, the file path, else the tool's name. */
export function permissionSubject(entry) {
  const input = (entry && entry.input) || {};
  const arg = typeof input.command === 'string' && input.command.trim() ? input.command
    : typeof input.file_path === 'string' && input.file_path ? input.file_path
      : typeof input.notebook_path === 'string' && input.notebook_path ? input.notebook_path
        : typeof input.path === 'string' && input.path ? input.path
          : typeof input.url === 'string' && input.url ? input.url
            : typeof input.host === 'string' && input.host ? input.host
              : '';
  return cut(arg || (entry && (entry.displayName || entry.toolName)) || 'a tool', 80);
}

/** A question card's first question. */
function firstQuestion(entry) {
  const qs = entry && entry.input && Array.isArray(entry.input.questions) ? entry.input.questions : [];
  const q = qs.length && qs[0] ? (qs[0].question || qs[0].header || '') : '';
  return cut(q || (entry && (entry.title || entry.description)) || 'a question', 80);
}

/** "14:00": a local 24-hour time. */
export function clockOf(ms) {
  const d = new Date(Number(ms));
  if (!Number.isFinite(d.getTime())) return '';
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

const isPending = (e) => !!e && (!e.status || e.status === 'pending');

/**
 * What the chat waits on.
 *
 * @param {object} s  a chat, or anything shaped like one:
 *   pending    Map or array of { entry } / entries: open permission and question cards
 *   plan       { status } ('proposed' while a plan waits for approval)
 *   messages   the chat's entries (for homepool requests: kind 'homepool', status 'pending')
 *   secrets    [{ name, entryId }] secrets it asked for that nobody has answered; entryId is the call that
 *              asked, when it is in the log
 *   pcWaiting  { pc } when a prompt in a chat on a PC can only be answered there
 *   state      'waiting' when the turn is parked on its own background work
 *   waiting    Map taskId -> { label, command, description } of the background work it waits on
 *   limitResetsAt  ms of a usage-limit reset ahead
 *   factory    { runId, items } for a factory's Director: its run's view.waiting permissions and
 *              Ask me questions (factory-view.js), the person's to answer (capability 'factory-run-view')
 * @param {{ now?: number }} [o]
 * @returns {null | { kind: string, words: string, code: string, target: object, more: number }}
 */
export function waitingOf(s, { now = Date.now() } = {}) {
  if (!s) return null;
  const found = [];
  const pend = s.pending instanceof Map ? [...s.pending.values()] : Array.isArray(s.pending) ? s.pending : [];
  const entries = pend.map((p) => (p && p.entry ? p.entry : p)).filter(isPending);
  const perms = entries.filter((e) => e.kind === 'permission' && e.toolName !== 'ExitPlanMode');
  const plans = entries.filter((e) => e.kind === 'permission' && e.toolName === 'ExitPlanMode');
  const questions = entries.filter((e) => e.kind === 'question');

  for (const e of perms) {
    const code = permissionSubject(e);
    found.push({ kind: 'permission', words: 'Waiting for you: allow ' + code, code, target: { entryId: e.id } });
  }
  for (const e of questions) {
    found.push({ kind: 'question', words: 'Waiting for your answer: ' + firstQuestion(e), code: '', target: { entryId: e.id } });
  }
  if (s.factory && Array.isArray(s.factory.items)) {
    for (const w of s.factory.items) {
      if (w && w.kind === 'permission') {
        // The command or address; else the tool's name ("TodoWrite"), never the card's "Allow …".
        const code = cut(w.mono || String(w.title || '').replace(/^Allow\s+/, '') || 'a tool', 80);
        found.push({ kind: 'factory', words: 'Waiting for you: allow ' + code, code, target: { runId: String(s.factory.runId || ''), id: String(w.id || '') } });
      } else if (w && w.kind === 'ask') {
        found.push({ kind: 'factory', words: 'Waiting for your answer: ' + cut(w.title || 'a question', 80), code: '', target: { runId: String(s.factory.runId || ''), id: String(w.tokenId || '') } });
      }
    }
  }
  if (plans.length || (s.plan && s.plan.status === 'proposed')) {
    found.push({ kind: 'plan', words: 'Waiting for you to approve the plan', code: '', target: plans.length ? { plan: true, entryId: plans[0].id } : { plan: true } });
  }
  for (const e of Array.isArray(s.messages) ? s.messages : []) {
    if (e && e.kind === 'homepool' && e.status === 'pending') {
      found.push({ kind: 'homepool', words: 'Waiting for you: homepool access', code: '', target: { entryId: e.id } });
    }
  }
  for (const r of Array.isArray(s.secrets) ? s.secrets : []) {
    if (!r) continue;
    const code = cut(r.name || 'a secret', 80);
    found.push({ kind: 'secret', words: 'Waiting for you: the secret ' + code, code, target: r.entryId ? { entryId: r.entryId } : {} });
  }
  if (s.pcWaiting && s.pcWaiting.pc) {
    found.push({ kind: 'pc', words: 'Waiting for you on your PC', code: '', target: { pc: String(s.pcWaiting.pc) } });
  }
  if (s.state === 'waiting' && s.waiting && typeof s.waiting.entries === 'function') {
    for (const [taskId, w] of s.waiting.entries()) {
      if (w && w.until && w.until < now) continue;
      const what = cut((w && (w.description || w.command)) || (w && w.label) || 'background work', 60);
      found.push({ kind: 'task', words: 'Waiting for a background task: ' + what, code: what, target: { taskId: String(taskId) } });
    }
  }
  const resetsAt = Number(s.limitResetsAt) || 0;
  if (resetsAt > now) {
    const at = clockOf(resetsAt);
    found.push({ kind: 'limit', words: 'Waiting for the usage limit: resumes at ' + at, code: at, target: { resetsAt } });
  }
  if (!found.length) return null;
  found.sort((a, b) => WAITING_KINDS.indexOf(a.kind) - WAITING_KINDS.indexOf(b.kind));
  return { ...found[0], more: found.length - 1 };
}

/** The same answer as a string, for a comparison (a `meta` event only when it changed). */
export function waitingKey(w) {
  return w ? JSON.stringify([w.kind, w.words, w.target, w.more]) : '';
}
