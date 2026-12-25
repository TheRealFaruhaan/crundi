/**
 * voice/watches.js — the chats Cru reports on: those it set going (reported
 * on for one turn), and those it was asked to follow (every turn, until
 * unwatch_chat). Kept on disk, so a server restart doesn't drop a follow.
 * A parked chat keeps its id when resumed, so its watch carries over.
 *
 * A follow is only ever turned off by unwatch: watching a followed chat again
 * (send_to_chat, start_chat, a job, watch_chat without follow) keeps it.
 *
 * With them, in the same file, what is held of each chat until Cru has been
 * told (chat-reports.js decides when): a one-turn watch ends and its turn is
 * held in one write, so a stop in between loses neither. A chat with
 * something held and no watch is marked ended.
 */

import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { dirname } from 'node:path';

/** Turns kept in words for one report; more than that are counted. */
const KEEP_TURNS = 25;

export function createWatchStore({ file = '' } = {}) {
  // chat id -> { title, project, follow, told: Set of pending ids already reported }
  const map = new Map();
  // chat id -> { title, project, turns: [{ text, at, now? }], more, asks: [{ what, ids, at }], said, firstAt }
  // (a turn's now: it is told at once, not held for a rest)
  const heldBy = new Map();
  const heldFrom = (id, w, h) => {
    const turns = (Array.isArray(h.turns) ? h.turns : []).filter((t) => t && typeof t === 'object').map((t) => ({ text: String(t.text || ''), at: Number(t.at) || 0, ...(t.now ? { now: true } : {}) }));
    const asks = (Array.isArray(h.asks) ? h.asks : []).filter((a) => a && a.what).map((a) => ({ what: String(a.what), ids: Array.isArray(a.ids) ? a.ids.map(String) : [], at: Number(a.at) || 0 }));
    if (turns.length || asks.length) heldBy.set(id, { title: String(w.title || ''), project: String(w.project || ''), turns, more: Number(h.more) || 0, asks, said: String(h.said || ''), firstAt: Number(h.firstAt) || 0 });
  };
  if (file) {
    try {
      const saved = JSON.parse(readFileSync(file, 'utf-8'));
      for (const [id, w] of Object.entries(saved || {})) {
        if (!id || !w || typeof w !== 'object') continue;
        if (!w.ended) map.set(id, { title: String(w.title || ''), project: String(w.project || ''), follow: !!w.follow, told: new Set() });
        if (w.held && typeof w.held === 'object') heldFrom(id, w, w.held);
      }
    } catch { /* none yet */ }
  }
  function save() {
    if (!file) return;
    const out = {};
    for (const [id, w] of map) out[id] = { title: w.title, project: w.project, follow: !!w.follow };
    for (const [id, { title, project, ...h }] of heldBy) out[id] = { ...(out[id] || { title, project, follow: false, ended: true }), held: h };
    try {
      mkdirSync(dirname(file), { recursive: true });
      const tmp = `${file}.tmp`;
      writeFileSync(tmp, JSON.stringify(out), { mode: 0o600 });
      renameSync(tmp, file);
    } catch (err) { console.warn('[voice] could not save the watched chats:', err.message); }
  }
  function hold(id, w, at) {
    let h = heldBy.get(id);
    if (!h) { h = { title: '', project: '', turns: [], more: 0, asks: [], said: '', firstAt: at }; heldBy.set(id, h); }
    h.title = w.title || h.title; h.project = w.project || h.project;
    return h;
  }
  return {
    get: (id) => map.get(id),
    has: (id) => map.has(id),
    get size() { return map.size; },
    list: () => [...map.entries()].map(([id, w]) => ({ id, title: w.title, project: w.project, follow: !!w.follow })),
    /** Watch [id]; follow: every turn. An existing follow is never turned off here. */
    watch(id, title, project, { follow = false } = {}) {
      if (!id) return null;
      const was = map.get(id);
      const w = { title: title || was?.title || '', project: project || was?.project || '', follow: !!follow || !!was?.follow, told: was?.told || new Set() };
      map.set(id, w);
      save();
      return w;
    },
    unwatch(id) { const had = map.delete(id); if (had) save(); return had; },
    /**
     * The chat finished its turn ({ text, at }): held, and a one-turn watch
     * ends here. now: to be told at once. Gives what is held (null when the
     * chat is not watched).
     */
    turnEnded(id, turn = {}, { now = false } = {}) {
      const w = map.get(id);
      if (!w) return null;
      const at = Number(turn.at) || Date.now();
      const h = hold(id, w, at);
      h.turns.push({ text: String(turn.text || ''), at, ...(now ? { now: true } : {}) });
      while (h.turns.length > KEEP_TURNS) { h.turns.shift(); h.more += 1; }
      w.told = new Set();
      if (!w.follow) map.delete(id);
      save();
      return h;
    },
    /** The chat waits on the owner: held to be told at once, with [said] before it. */
    asked(id, { what, ids = [], at = Date.now() }, said = '') {
      const w = map.get(id);
      if (!w) return null;
      const h = hold(id, w, at);
      h.asks.push({ what: String(what), ids: ids.map(String), at });
      h.said = String(said || '');
      save();
      return h;
    },
    held: (id) => heldBy.get(id) || null,
    /** Something held for the chat is not to wait for a rest. */
    heldNow: (id) => { const h = heldBy.get(id); return !!h && (!!h.asks.length || h.turns.some((t) => t.now)); },
    heldIds: () => [...heldBy.keys()],
    /** Cru was told this much of what is held; false when nothing is left. */
    told(id, { turns = 0, more = 0, asks = 0 } = {}) {
      const h = heldBy.get(id);
      if (!h) return false;
      // Turns counted out since then were the oldest, so among those told.
      const out = Math.min(turns, h.more - more);
      h.turns.splice(0, turns - out);
      h.more = Math.max(0, h.more - more - out);
      h.asks.splice(0, asks);
      if (!h.asks.length) h.said = '';
      if (!h.turns.length && !h.asks.length) heldBy.delete(id);
      else h.firstAt = (h.turns[0] || h.asks[0]).at;
      save();
      return heldBy.has(id);
    },
    /** What is held for the chat is no longer wanted. */
    drop(id) { if (heldBy.delete(id)) save(); },
  };
}
