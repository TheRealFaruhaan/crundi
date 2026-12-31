/**
 * chat-schedule.js — deferred chat messages.
 *
 * "Write it now, send it when X happens." Distinct from schedule-store.js,
 * which fires project TASKS (spawn an agent, run a command, poke a service) on
 * condition sets. This is narrower and chat-shaped: a queued user turn for a
 * conversation, with one of three triggers.
 *
 *   time        — at a wall-clock moment
 *   turn-end    — when the running turn finishes (or the next one, if idle)
 *   limit-reset — when the rolling 5-hour usage window rolls over
 *
 * Bound to the CHAT it was written in (since several chats can share a
 * project): its chat id, and its Claude conversation id, which survives a
 * restart and a relaunch. Delivered only into that chat; if it is closed or
 * busy the message waits. Items from before carry no chat and keep the old
 * rule below (any idle chat of the project).
 *
 * Keyed by PROJECT, never by session id alone. Session ids are minted per process and
 * do not survive a restart, so anything pinned to one is orphaned the moment
 * Crundi reopens — the same trap that stranded chat drafts. The project is the
 * identity that lasts, matching the stored transcript and the draft.
 *
 * Delivery only ever happens into a live, idle session for that project. A
 * scheduled message never spawns Claude by itself: starting an unattended agent
 * on a timer is a much bigger promise than "send this text later", and it is
 * not one the user made here. With nothing running the item simply waits, and
 * says so, rather than firing into the void.
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync } from 'fs';
import { join } from 'path';
import { randomBytes } from 'crypto';
import { config } from './config.js';
import { getProject, splitWorktreeAlias } from './project-store.js';

const TICK_MS = 15_000;
// How long an observed-but-undelivered rollover stays deliverable.
const PENDING_RESET_TTL_MS = 2 * 60 * 60 * 1000;
// How long to leave the rollover to the limit warmer before arming it here.
// The warmer ticks every 60s and its ping may take up to 90s, so this has to
// clear both with room to spare — see the note on lapsedAt.
const WARMER_GRACE_MS = 5 * 60_000;
const MAX_ITEMS = 200;
const MAX_TEXT = 20_000;
export const TRIGGERS = ['time', 'turn-end', 'limit-reset'];

/**
 * @param {object} [o.panes]  parked panes ({ has(id), resume(id) }): a chat with a
 *   message due is woken rather than left asleep with the message stuck.
 */
export function createChatSchedule({ claudeUi, getLatestUsage, warmerActive = () => false, panes = null, projectExists = null } = {}) {
  // A project is there while Crundi can find its folder, or while a chat of it is open (a project found another way,
  // as in the tests). Gone: neither (review F1).
  const exists = projectExists || ((alias) => !!getProject(alias)
    || !!(claudeUi && claudeUi.list && claudeUi.list().some((s) => s && s.project === alias)));
  const FILE = () => join(config.dataDir, 'chat-schedule.json');
  let items = [];
  let timer = null;
  let listeners = new Set();
  // The window reset we last observed, so a rollover is detectable as a CHANGE
  // rather than by watching the clock pass a boundary we might sleep through.
  let seenReset = null;
  // A rollover that has been OBSERVED but not yet delivered.
  //
  // Observing one is an instant; delivering needs a live idle session, which
  // may not exist in that instant. The two used to be the same tick — the
  // rollover was noticed and the anchor cleared together — so a message had a
  // single 15-second chance every five hours and otherwise waited forever.
  // Latched here instead, and persisted, so the reset stays owed until it is
  // actually used.
  let pendingReset = null;
  // A rollover this module spotted BY ITSELF, and the moment it spotted it.
  //
  // Not the same thing as pendingReset, and the distinction is the whole point:
  // the limit warmer owns this trigger. Its rule is that a limit-reset message
  // runs INTO an open window, after the ping that opens one and after any line
  // Claude wrote — so it must be the last step, and it pushes here via
  // onLimitReset().
  //
  // This module also detects the rollover on its own, and it is much faster at
  // it: 15s tick versus the warmer's 60s tick plus a ping. Arming straight from
  // that beat the warmer to it every single time, and the delivered message
  // then opened the window itself — so the warmer's next tick saw a window
  // already open, returned early, and never pinged or generated anything. The
  // warmer trigger was dead code in practice. Measured at a real rollover:
  // boundary 09:50:00.4, message delivered 09:50:07.8, warmer's last ping still
  // five hours earlier.
  //
  // So self-detection is demoted to a safety net: it only arms once the warmer
  // has plainly not taken it, or when there is no warmer running to wait for.
  let lapsedAt = null;

  function genId() { return randomBytes(8).toString('hex'); }

  function load() {
    try {
      if (!existsSync(FILE())) return;
      const d = JSON.parse(readFileSync(FILE(), 'utf-8'));
      if (d && Array.isArray(d.items)) items = d.items;
      if (d && d.seenReset) seenReset = d.seenReset;
      if (d && d.pendingReset) pendingReset = d.pendingReset;
      if (d && d.lapsedAt) lapsedAt = d.lapsedAt;
    } catch { /* start empty rather than crash the server */ }
  }

  function save() {
    try {
      mkdirSync(config.dataDir, { recursive: true });
      const tmp = FILE() + '.tmp';
      writeFileSync(tmp, JSON.stringify({ items, seenReset, pendingReset, lapsedAt }), { mode: 0o600 });
      renameSync(tmp, FILE());
    } catch { /* best effort */ }
  }

  load();

  // What changed since the last emit(): each listener is told the projects and the chats whose scheduled
  // messages were added, cancelled, sent or dropped (capability 'chat-schedule-events'), so a client
  // refreshes the rows it shows on the event instead of asking again on a clock.
  let touched = [];
  function touch(it) { if (it) touched.push(it); }
  function emit() {
    const projects = [...new Set(touched.map((x) => x.project).filter(Boolean))];
    const chats = [...new Set(touched.map((x) => x.chat && x.chat.id).filter(Boolean))];
    touched = [];
    for (const fn of listeners) { try { fn({ projects, chats }); } catch { /* ignore */ } }
  }

  /**
   * When this item is expected to fire, as a sortable number — the UI leads with
   * the next one to go off.
   *
   * turn-end sorts to the very front: it fires at the end of the current turn,
   * which is sooner than any clock-based trigger the user would plausibly set.
   */
  function nextFireAt(it, now = Date.now()) {
    if (it.trigger.type === 'time') return Date.parse(it.trigger.at) || 0;
    if (it.trigger.type === 'turn-end') return now;
    if (it.trigger.type === 'limit-reset') {
      const r = currentReset();
      return r ? Date.parse(r) : now + 5 * 3600 * 1000;
    }
    return now;
  }

  /**
   * When the current 5-hour window ends, as a timestamp - or null when there
   * is no open window.
   *
   * The upstream value carries microseconds that differ on EVERY poll for the
   * same window:
   *
   *   2026-08-28T21:40:00.297562+00:00
   *   2026-08-28T21:40:00.379392+00:00
   *   2026-08-28T21:40:00.100972+00:00
   *
   * It used to be compared as a raw string, so every poll looked like a
   * rollover and anything waiting on the limit reset fired on the next tick
   * instead of at the reset. Parsed to an instant here so the caller can ask
   * whether it has passed, rather than whether it changed.
   */
  function currentReset() {
    try {
      const u = getLatestUsage ? getLatestUsage() : null;
      const raw = (u && u.ok && u.fiveHour && u.fiveHour.resetsAt) || null;
      if (!raw) return null;
      const ms = Date.parse(raw);
      return Number.isFinite(ms) ? ms : null;
    } catch { return null; }
  }

  function decorate(it) {
    return { ...it, nextFireAt: nextFireAt(it) };
  }

  /** Is this item for that chat? (Unbound items show in every chat of the project.) */
  function forChat(it, chatId) {
    if (!chatId || !it.chat) return true;
    if (it.chat.id === chatId) return true;
    const conv = claudeUi && claudeUi.meta ? (claudeUi.meta(chatId) || {}).sessionId : '';
    return !!(conv && it.chat.conversation && conv === it.chat.conversation);
  }

  function list(project, chatId = '') {
    const k = String(project || '').toLowerCase();
    return items
      .filter(it => it.status === 'pending' && (!k || it.project === k) && forChat(it, chatId))
      .map(decorate)
      .sort((a, b) => a.nextFireAt - b.nextFireAt);
  }

  /** Recently fired/failed items, newest first — so a send is not silent. */
  function recent(project, limit = 10, chatId = '') {
    const k = String(project || '').toLowerCase();
    return items
      .filter(it => it.status !== 'pending' && (!k || it.project === k) && forChat(it, chatId))
      .sort((a, b) => (b.firedAt || 0) - (a.firedAt || 0))
      .slice(0, limit);
  }

  function add({ project, text, trigger, chatId = '' } = {}) {
    const k = String(project || '').toLowerCase();
    if (!k) return { ok: false, error: 'A project is required' };
    const body = String(text || '').trim();
    if (!body) return { ok: false, error: 'The message is empty' };
    const type = trigger && trigger.type;
    if (!TRIGGERS.includes(type)) return { ok: false, error: `Unknown trigger "${type}"` };

    let at = null;
    if (type === 'time') {
      at = Date.parse(trigger.at);
      if (!Number.isFinite(at)) return { ok: false, error: 'That is not a valid time' };
      if (at < Date.now() - 60_000) return { ok: false, error: 'That time has already passed' };
      at = new Date(at).toISOString();
    }

    // The chat it belongs to: its id, and the conversation it holds (which
    // outlives the id across restarts and relaunches).
    let chat = null;
    if (chatId && claudeUi && claudeUi.meta) {
      const m = claudeUi.meta(chatId);
      if (!m) return { ok: false, error: 'That chat is not open' };
      chat = { id: String(chatId), conversation: m.sessionId || '', title: m.title || '' };
    }
    // A worktree's message keeps its branch and project, to be said if it cannot be sent (review F61).
    let where = null;
    if (k.includes('@')) { try { const p = getProject(k); if (p && p.parent && p.worktree) where = { project: p.parent, name: String(p.name || ''), branch: p.worktree.branch || '' }; } catch { where = null; } }
    const it = {
      id: genId(), project: k, text: body.slice(0, MAX_TEXT), ...(chat ? { chat } : {}), ...(where ? { where } : {}),
      trigger: type === 'time' ? { type, at } : { type },
      status: 'pending', createdAt: Date.now(), firedAt: 0, error: '',
    };
    load();   // pick up anything the other process added since we last read
    items.push(it);
    if (items.length > MAX_ITEMS) {
      // Drop the oldest settled ones first; pending work is never discarded.
      const settled = items.filter(x => x.status !== 'pending').sort((a, b) => a.createdAt - b.createdAt);
      const cull = new Set(settled.slice(0, items.length - MAX_ITEMS).map(x => x.id));
      items = items.filter(x => !cull.has(x.id));
    }
    save();
    touch(it);
    emit();
    return { ok: true, item: decorate(it) };
  }

  function remove(id) {
    load();
    const before = items.length;
    touch(items.find(it => it.id === id));
    items = items.filter(it => it.id !== id);
    if (items.length === before) return { ok: false, error: 'Not found' };
    save();
    emit();
    return { ok: true };
  }

  /**
   * The live session this item may go to, if it can take a turn right now:
   * its own chat (by id, else by conversation), never another one. Items with
   * no chat (from before) go to any idle chat of the project.
   */
  function idleSessionFor(it) {
    if (!claudeUi) return null;
    const mine = claudeUi.list().filter(s => s.project === it.project && s.status === 'running');
    if (!it.chat) return mine.find(s => s.agentState === 'idle') || null;
    const own = mine.find(s => s.id === it.chat.id) || (it.chat.conversation ? mine.find(s => s.sessionId === it.chat.conversation) : null);
    return own && own.agentState === 'idle' ? own : null;
  }

  // Chats being woken for a due message: id -> started at. Resuming takes a
  // few seconds; this keeps one wake per chat while it does.
  const waking = new Map();
  const WAKE_RETRY_MS = 2 * 60_000;

  /**
   * The item's chat was put to sleep (parked for idleness or by a restart):
   * resume it in place, and deliver once it is up. Its id may change on
   * resume; the conversation does not, which is what the item follows.
   */
  function wake(it) {
    if (!panes || !it.chat || !panes.has(it.chat.id)) return false;
    const id = it.chat.id;
    const at = waking.get(id);
    if (at && Date.now() - at < WAKE_RETRY_MS) return true;
    waking.set(id, Date.now());
    // Saved at once: every tick re-reads the file (see refresh), and the
    // woken mark is what lets a turn-end message go once the chat is back.
    for (const x of items) if (x.status === 'pending' && x.chat && x.chat.id === id) x.woken = true;
    save();
    console.log(`[chat-schedule] waking a parked chat in "${it.project}" for a scheduled message`);
    Promise.resolve(panes.resume(id)).then((r) => {
      refresh();
      for (const x of items) {
        if (!x.chat || x.chat.id !== id) continue;
        if (x.status === 'pending') x.woken = true;
        if (r && r.ok && r.id && r.id !== id) x.chat.id = r.id;
      }
      save();
      if (!r || !r.ok) {
        // Not woken: the next try waits WAKE_RETRY_MS from now, whatever the cause (it used to be tried again 5 s
        // later, and every 5 s after that, for as long as the server ran: review F1).
        waking.set(id, Date.now());
        console.warn(`[chat-schedule] could not wake the chat: ${(r && r.error) || 'unknown'}; trying again in ${Math.round(WAKE_RETRY_MS / 60_000)} min`);
        return;
      }
      // Give the resumed chat a moment to come up idle, then try.
      setTimeout(() => { waking.delete(id); tick(); }, 5000);
    }).catch((err) => { waking.set(id, Date.now()); console.warn('[chat-schedule] wake failed:', err.message); });
    return true;
  }

  /**
   * The owner closed this chat (not a park, not a restart): its messages
   * still to come go with it, as nothing will ever send them.
   * @returns {number} how many were dropped
   */
  function discardFor(chatId, conversation = '') {
    if (!chatId && !conversation) return 0;
    load();
    const before = items.length;
    const gone = (it) => it.status === 'pending' && it.chat
      && ((chatId && it.chat.id === chatId) || (conversation && it.chat.conversation === conversation));
    items.filter(gone).forEach(touch);
    items = items.filter(it => !gone(it));
    const dropped = before - items.length;
    if (dropped) {
      save();
      emit();
      console.log(`[chat-schedule] the chat was closed: dropped ${dropped} scheduled message(s)`);
    }
    return dropped;
  }

  /** Does this chat have a message still to come? Then it should not be put to sleep. */
  function hasPendingFor(chatId) {
    if (!chatId) return false;
    return items.some(it => it.status === 'pending' && !!it.chat && forChat(it, chatId));
  }

  /**
   * Why a message whose place is gone cannot be sent, in the person's words (review F61): a worktree by its branch
   * and its project's name, never its @ alias. An older item has no `where`: its folder's name stands for the branch.
   */
  function goneWords(it) {
    const w = it.where || null;
    const split = splitWorktreeAlias(it.project);
    let parentP = null;
    const parent = w ? w.project : split ? split.parent : '';
    if (parent) { try { parentP = getProject(parent); } catch { parentP = null; } }
    if (w || (split && parentP && !parentP.parent)) {
      const name = (parentP && parentP.name) || (w && w.name) || parent;
      const branch = (w && w.branch) || (split ? split.id.replace(/-[0-9a-f]{6}$/, '') : '');
      return `The worktree ${branch ? `${branch} ` : ''}of the project ${name} is gone, so this message cannot be sent.`;
    }
    let name = '';
    try { const p = getProject(it.project); name = p && p.name ? p.name : ''; } catch { name = ''; }
    return `The project ${name || it.project} no longer exists, so this message cannot be sent.`;
  }

  function deliver(it) {
    const s = idleSessionFor(it);
    if (!s) {
      // Its project is gone (a worktree removed, its folder deleted, a project removed): nothing will ever take it.
      // Failed once, with the reason, rather than woken and retried for ever (review F1).
      let there = true;
      try { there = exists(it.project); } catch { there = true; }
      if (!there) {
        it.status = 'failed';
        it.error = goneWords(it);
        it.firedAt = Date.now();
        touch(it);
        console.warn(`[chat-schedule] ${it.error}`);
        return true;
      }
      wake(it);
      return false;   // asleep: wake it; busy: try again next tick
    }
    const r = claudeUi.sendMessage(s.id, it.text);
    it.firedAt = Date.now();
    touch(it);
    if (r && r.ok) {
      it.status = 'sent';
      console.log(`[chat-schedule] sent a ${it.trigger.type} message to "${it.project}"`);
    } else {
      it.status = 'failed';
      it.error = (r && r.error) || 'Send failed';
      console.warn(`[chat-schedule] delivery failed for "${it.project}": ${it.error}`);
    }
    return true;
  }

  /**
   * Re-read before acting. A --dev run keeps its own data folder now, but
   * DATA_DIR can still point two processes at ONE folder, which then tick over
   * ONE file. Without this each holds a stale copy, both see the same item as
   * pending, and it gets delivered twice.
   */
  function refresh() { load(); }

  /** Fire everything whose trigger has come due. */
  function tick() {
    refresh();
    if (!items.some(it => it.status === 'pending')) return;
    const now = Date.now();

    // Detect a window rollover as a change in the reported reset time. Watching
    // for the clock to pass a boundary would miss it whenever the process was
    // asleep or the poll landed on the wrong side of it.
    // ONE condition, and it must be provable: we observed a window ending at T,
    // and the clock is now past T. Nothing here infers a reset from the reported
    // value moving - that is what fired this early in the first place, and a
    // value that jumps could always be the API revising an open window rather
    // than a window closing. This cannot fire before the reset: it fires only
    // once the end we recorded is genuinely in the past.
    //
    // The limit warmer has always compared the instant to the clock
    // (resetsAt > now) rather than watching for changes, which is exactly why
    // it was never affected.
    //
    // Being late is acceptable here; being early is not. A stale poll or a
    // sleeping process only delays this, because the condition stays true until
    // a newer window replaces it.
    const reset = currentReset();

    // The window we were watching has ended. Latch it and drop the anchor, so
    // this is recognised once and then stays owed until something can take it.
    if (seenReset && now >= seenReset) {
      if (!pendingReset && !lapsedAt) lapsedAt = now;
      seenReset = null;
      save();
    }
    // Hand the first few minutes to the warmer, which delivers this through
    // onLimitReset() once it has finished its whole pass. Only step in if it
    // is switched off, or if it has had its window and said nothing.
    if (lapsedAt && !pendingReset && (!warmerActive() || now - lapsedAt >= WARMER_GRACE_MS)) {
      pendingReset = now;
      lapsedAt = null;
      save();
    }
    // Adopt the next window once one is actually open. A null reset is the
    // NORMAL report immediately after a rollover — the rolling window does not
    // exist again until the next message — so it must not be written over the
    // anchor, which is what disarmed this entirely.
    if (reset !== null && reset > now && (seenReset === null || reset > seenReset)) {
      seenReset = reset;
      save();
    }
    // Bounded: "when the limit resets" stops meaning that after long enough,
    // and a message landing hours later out of nowhere is its own surprise.
    if (pendingReset && now - pendingReset > PENDING_RESET_TTL_MS) { pendingReset = null; save(); }
    const rolled = !!pendingReset;

    let changed = false;
    for (const it of items) {
      if (it.status !== 'pending') continue;
      const t = it.trigger.type;
      let due = false;
      if (t === 'time') due = Date.parse(it.trigger.at) <= now;
      else if (t === 'limit-reset') due = rolled;
      // A chat that is asleep has ended its turn: wake it and send. A chat
      // woken for it comes back idle, so there is no turn end left to wait for.
      else if (t === 'turn-end') due = !!it.woken || !!(it.chat && panes && panes.has(it.chat.id));
      if (!due) continue;
      if (deliver(it)) { changed = true; if (t === 'limit-reset') pendingReset = null; }
    }
    if (changed) { save(); emit(); }
  }

  /**
   * Something else saw the 5-hour window roll over.
   *
   * The limit warmer notices this reliably — it compares the window's end to
   * the clock, which is why it was never subject to the bug that stranded these
   * messages. The reset notifier sees it too. Both push here, and both may
   * push for the same rollover: arming is idempotent, so the duplicate costs
   * nothing and the two cover each other's blind spots (the warmer is opt-in
   * and skips while a session is busy; the notifier needs a usage poll).
   */
  function onLimitReset() {
    refresh();
    // The warmer has finished its pass, so this is the intended path. Clearing
    // lapsedAt retires the safety net for this rollover — it exists only for
    // the case where this call never comes.
    if (!pendingReset) { pendingReset = Date.now(); }
    lapsedAt = null;
    save();
    // Try immediately rather than waiting up to 15s for the next tick.
    tick();
  }

  /**
   * Drop everything waiting on a limit reset, and say how many there were.
   *
   * Called when the limit warmer is switched off. The warmer is what makes the
   * trigger meaningful — it is the thing that notices the rollover and opens
   * the window the message runs into — so leaving these queued would leave
   * items that look scheduled and would sit there until the 2-hour TTL quietly
   * expired them. Removed outright rather than marked failed: the user turned
   * the feature off, which is not a delivery failure worth reporting later.
   */
  function clearLimitReset() {
    load();
    const before = items.length;
    items.filter(it => it.status === 'pending' && it.trigger.type === 'limit-reset').forEach(touch);
    items = items.filter(it => !(it.status === 'pending' && it.trigger.type === 'limit-reset'));
    const cleared = before - items.length;
    // The rollover itself is no longer owed to anyone.
    pendingReset = null;
    lapsedAt = null;
    if (cleared) { save(); emit(); } else { save(); }
    return cleared;
  }

  /** How many messages are queued on the limit reset. For warning before clearing. */
  function countPendingLimitReset() {
    refresh();
    return items.filter(it => it.status === 'pending' && it.trigger.type === 'limit-reset').length;
  }

  /** Is anything waiting on a limit reset? Lets callers skip needless polling. */
  function hasPendingLimitReset() {
    refresh();
    return items.some(it => it.status === 'pending' && it.trigger.type === 'limit-reset');
  }

  /**
   * A session finished a turn. Anything waiting on turn-end for that project
   * goes now — this is the moment it was waiting for.
   */
  function onTurnEnd(project, chatId = '') {
    refresh();
    const k = String(project || '').toLowerCase();
    let changed = false;
    for (const it of items) {
      if (it.status !== 'pending' || it.project !== k) continue;
      if (it.trigger.type !== 'turn-end') continue;
      // A chat's message waits for THAT chat's turn to end.
      if (it.chat && chatId && !forChat(it, chatId)) continue;
      if (deliver(it)) changed = true;
      // One per turn end: a burst of queued turns would otherwise all land at
      // once, and the second could not be delivered anyway (the session is busy
      // again the instant the first is sent).
      if (changed) break;
    }
    if (changed) { save(); emit(); }
  }

  function start() {
    if (timer) return;
    timer = setInterval(tick, TICK_MS);
    if (timer.unref) timer.unref();
  }

  function stop() { clearInterval(timer); timer = null; }
  function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

  start();

  return { list, recent, add, remove, discardFor, onTurnEnd, hasPendingFor, onLimitReset, hasPendingLimitReset, countPendingLimitReset, clearLimitReset, onChange, tick, stop, TRIGGERS };
}
