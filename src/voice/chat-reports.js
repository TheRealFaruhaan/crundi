/**
 * voice/chat-reports.js: when Cru is told what a watched chat did, and in
 * what words (25 Dec 2026).
 *
 * What happened: every turn's end of a chat she follows woke her at once, so
 * three short turns in a minute were three reports, each a whole turn of
 * hers. And the words were read when the report was made (again at each
 * retry), not when the turn ended, so an older turn's could be lost.
 *
 * So:
 *  - a followed chat's turn is held: the report goes [REST_MS] after the last
 *    turn's end with the chat at rest, at most [MAX_HOLD_MS] after the first
 *    held turn, also while the chat works;
 *  - what a turn said last is taken when that turn ends, and one report
 *    covers every turn held, in order;
 *  - a question or a permission goes at once and takes the held turns along;
 *    so does a turn of a chat watched for one turn, or of one of her jobs;
 *  - while a report waits for her (she is busy, or it is tried again), what
 *    the same chat does next joins it: the words are put together only when
 *    her turn for it comes (take);
 *  - all of it is on disk with the watches (watches.js) until it is
 *    delivered, so what a stop of the server cut off is reported after it.
 *
 * No timer runs while nothing is held.
 */

/** A followed chat is at rest this long before its report goes. */
export const REST_MS = 30_000;
/** …and a held turn never waits longer than this. */
export const MAX_HOLD_MS = 5 * 60_000;
/** Cru was busy, or could not answer: tried again after this, this often; the last try is a plain report. */
export const RETRY_MS = 20_000;
export const REPORT_TRIES = 6;
/** The room for what a chat said in one note, shared by the turns it covers. */
export const NOTE_CHARS = 1500;
/** A turn is quoted with at least this much; past that the oldest are counted, not quoted. */
const MIN_CHARS = 60;
const MAX_QUOTED = Math.floor(NOTE_CHARS / MIN_CHARS);

const flat = (t) => String(t || '').replace(/\s+/g, ' ').trim();
const cut = (t, n) => (t.length > n ? `${t.slice(0, Math.max(0, n - 1)).trimEnd()}…` : t);

/** [texts] cut to [total] together: short ones stay whole, long ones share the rest evenly. */
export function shareOut(texts, total = NOTE_CHARS) {
  let room = total, left = texts.length;
  const at = new Array(texts.length).fill(0);
  for (const i of texts.map((t, k) => k).sort((a, b) => texts[a].length - texts[b].length)) {
    at[i] = Math.min(texts[i].length, Math.floor(room / left));
    room -= at[i]; left -= 1;
  }
  return texts.map((t, i) => cut(t, at[i]));
}

/**
 * What a chat said last in its latest turn, and nothing of the turn before
 * ('' when it said nothing). ended: the turn is over, so the last result is
 * its own; a failed one's reason is said too.
 */
export function turnWords(messages, { ended = true } = {}) {
  const list = messages || [];
  let i = list.length - 1, failed = '';
  if (ended) {
    while (i >= 0 && list[i].kind !== 'result') i--;
    if (i < 0) i = list.length - 1;
    else { const r = list[i--]; if (r.isError || (r.subtype && r.subtype !== 'success')) failed = flat(r.text) || 'This turn failed.'; }
  }
  let said = '';
  for (; i >= 0 && list[i].kind !== 'result'; i--) {
    if (list[i].kind === 'assistant-text' && flat(list[i].text)) { said = flat(list[i].text); break; }
  }
  if (!failed) return cut(said, NOTE_CHARS);
  return cut(said ? `${cut(said, NOTE_CHARS - 300)} (${cut(failed, 290)})` : failed, NOTE_CHARS);
}

const times = (n) => (n === 1 ? 'a turn' : `${n} turns`);

/**
 * The report in words, from what was held: { turns: [{ text }], more, asks:
 * [{ what, open }], said }. [more]: turns too many to keep; an ask's open:
 * false when nobody waits for its answer any more; [said]: what the chat said
 * just before it asked; gone: the chat was closed; busy: it is in a turn again. Gives { note, line, detail }: the note for Cru, and
 * the fixed words for when she can't answer.
 */
export function reportWords({ title = '', project = '', turns = [], more = 0, asks = [], said = '', gone = false, busy = false } = {}) {
  const name = `the "${title || 'untitled'}" chat in ${project}`;
  const head = `${title || 'The chat'} in ${project}`;
  const quoted = turns.slice(-MAX_QUOTED);
  const count = turns.length + more;
  const unquoted = count - quoted.length;
  const words = shareOut([...quoted.map((t) => flat(t.text)), flat(said)]);
  const last = words.pop();
  const each = words.map((t, i) => `${unquoted + i + 1}) ${t ? `"${t}"` : '(it said nothing)'}`);
  const skipped = unquoted > 0 ? `the first ${unquoted} ${unquoted === 1 ? 'is' : 'are'} not quoted here, there were too many; read_chat has them` : '';
  const several = `What it said at the end of each, oldest first${skipped ? ` (${skipped})` : ''}: ${each.join(' ')}`;
  const shown = [...(unquoted > 0 ? [`(${unquoted} earlier not shown)`] : []), ...each.map((t) => t.replace(/^(\d+)\) "([\s\S]*)"$/, '$1) $2'))].join('\n');
  const closed = gone ? ' The chat is no longer open.' : busy ? ' It is working again already.' : '';
  const asked = asks.map((a) => a.what).join('; and ');
  if (!asks.length) {
    if (count === 1) return { note: `${name} has finished its turn.${words[0] ? ` Its last message: "${words[0]}"` : ''}${closed}`, line: `${head} has finished its turn.`, detail: words[0] || '' };
    return {
      note: `${name} has finished ${times(count)}, one after another. ${several}${closed} This one report covers all of them: tell it as one piece of news, not turn by turn, and leave out none that matters.`,
      line: `${head} has finished ${times(count)}.`, detail: shown,
    };
  }
  const open = asks.some((a) => a.open !== false);
  const state = open ? `is waiting on the owner: ${asked}` : `was waiting on the owner (nobody waits for that answer any more): ${asked}`;
  const before = !count ? '' : count === 1 ? ` Before that it finished a turn${words[0] ? `, saying: "${words[0]}"` : ''}.` : ` Before that it finished ${times(count)}. ${several}`;
  return {
    note: `${name} ${state}.${last ? ` Its last message: "${last}"` : ''}${before}${gone ? closed : ''}${count ? ' This one report covers all of it.' : ''}`,
    line: `${head} ${open ? 'is' : 'was'} waiting on the owner: ${asked}.`,
    detail: [last, count === 1 ? words[0] : shown].filter(Boolean).join('\n'),
  };
}

/**
 * @param o.store    watches.js: the watches, and what is held (kept on disk)
 * @param o.deliver  async (id, take, { last }) => { ok, busy?, wait? }: asks Cru.
 *   take() gives what the report covers, when her turn for it has come (null:
 *   no longer wanted). ok: it was told. Anything else: tried again; wait: she
 *   cannot be asked now (kid mode), which is no try. last: the last try.
 * @param o.atOnce   (id) => true for a chat whose turns are told at once (her jobs)
 * @param o.working  (id) => true while the chat is in a turn
 */
export function createChatReports({ store, deliver, atOnce = () => false, working = () => false, now = () => Date.now(), setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  // chat id -> { due, timer, out, sent, tries, retryAt }; what is held itself is store.held(id).
  const run = new Map();
  let stopped = false;
  const live = (id) => { let r = run.get(id); if (!r) { r = { due: 0, timer: null, out: false, sent: null, tries: 0, retryAt: 0 }; run.set(id, r); } return r; };
  const quiet = (r) => { if (r.timer) clearTimer(r.timer); r.timer = null; };

  function plan(id) {
    const r = run.get(id);
    if (!r) return;
    quiet(r);
    if (stopped || r.out) return;
    r.timer = setTimer(() => { r.timer = null; reached(id); }, Math.max(0, Math.max(r.due, r.retryAt) - now()));
    r.timer?.unref?.();
  }
  const latest = (h) => Math.min(h.firstAt, now()) + MAX_HOLD_MS;

  function reached(id) {
    const r = run.get(id), h = store.held(id);
    if (!r || !h || r.out || stopped) return;
    // In a turn again: it waits for that one's end, up to the longest wait.
    if (!store.heldNow(id) && !r.retryAt && now() < latest(h) && working(id)) { r.due = Math.min(now() + REST_MS, latest(h)); plan(id); return; }
    send(id, r).catch(() => {});
  }

  async function send(id, r) {
    r.out = true; r.sent = null; r.retryAt = 0;
    // What is held when her turn comes; what the chat does after that is the next report's.
    const take = () => {
      if (run.get(id) !== r) return null;
      if (!r.sent) { const h = store.held(id); if (!h) return null; r.sent = { turns: h.turns.length, more: h.more, asks: h.asks.length, h: { ...h, turns: h.turns.slice(), asks: h.asks.slice() } }; }
      return r.sent.h;
    };
    let res = null;
    try { res = await deliver(id, take, { last: r.tries >= REPORT_TRIES }); } catch { /* tried again */ }
    r.out = false;
    if (run.get(id) !== r) return;   // no longer wanted (dropped), or held anew since
    if (res && res.ok && r.sent) {
      r.tries = 0;
      if (!store.told(id, r.sent)) { run.delete(id); return; }
      const h = store.held(id);
      if (!h) { run.delete(id); return; }
      r.due = store.heldNow(id) ? now() : Math.min(Math.max(r.due, now()), latest(h));
    } else {
      if (!(res && res.wait)) r.tries = Math.min(r.tries + 1, REPORT_TRIES);
      r.retryAt = now() + RETRY_MS;
    }
    r.sent = null;
    plan(id);
  }

  return {
    /** A turn of the chat ended: [text], what it said last. Not watched: nothing (false). */
    turnEnded(id, text = '') {
      const w = store.get(id);
      if (!w) return false;
      const at = now();
      const h = store.turnEnded(id, { text: cut(flat(text), NOTE_CHARS), at }, { now: !w.follow || !!atOnce(id) });
      const r = live(id);
      r.due = store.heldNow(id) ? at : Math.min(at + REST_MS, latest(h));
      plan(id);
      return true;
    },
    /** The chat waits on the owner: [what], for the prompts [ids]; [text]: what it said before asking. */
    asked(id, what, { ids = [], text = '' } = {}) {
      if (!store.get(id)) return false;
      store.asked(id, { what, ids, at: now() }, cut(flat(text), NOTE_CHARS));
      const r = live(id);
      r.due = now(); r.retryAt = 0; r.tries = 0;
      plan(id);
      return true;
    },
    /** Not watched any more: what is held for the chat is dropped. */
    drop(id) { const r = run.get(id); if (r) quiet(r); run.delete(id); store.drop(id); },
    /** After a start of the server: what it held when it stopped is told, once things have settled. */
    resume() { for (const id of store.heldIds()) { const r = live(id); r.due = now() + REST_MS; plan(id); } },
    /** The server stops: nothing more goes out; what is held stays on disk for the next start. */
    stop() { stopped = true; for (const r of run.values()) quiet(r); },
    /** Tests and diagnostics. */
    get waiting() { return [...run.keys()]; },
  };
}
