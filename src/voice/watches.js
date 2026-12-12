/**
 * voice/watches.js — the chats Cru reports on: those it set going (reported
 * on for one turn), and those it was asked to follow (every turn, until
 * unwatch_chat). Kept on disk, so a server restart doesn't drop a follow.
 * A parked chat keeps its id when resumed, so its watch carries over.
 *
 * A follow is only ever turned off by unwatch: watching a followed chat again
 * (send_to_chat, start_chat, a job, watch_chat without follow) keeps it.
 */

import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { dirname } from 'node:path';

export function createWatchStore({ file = '' } = {}) {
  // chat id -> { title, project, follow, told: Set of pending ids already reported }
  const map = new Map();
  if (file) {
    try {
      const saved = JSON.parse(readFileSync(file, 'utf-8'));
      for (const [id, w] of Object.entries(saved || {})) {
        if (id && w && typeof w === 'object') map.set(id, { title: String(w.title || ''), project: String(w.project || ''), follow: !!w.follow, told: new Set() });
      }
    } catch { /* none yet */ }
  }
  function save() {
    if (!file) return;
    const out = {};
    for (const [id, w] of map) out[id] = { title: w.title, project: w.project, follow: !!w.follow };
    try {
      mkdirSync(dirname(file), { recursive: true });
      const tmp = `${file}.tmp`;
      writeFileSync(tmp, JSON.stringify(out), { mode: 0o600 });
      renameSync(tmp, file);
    } catch (err) { console.warn('[voice] could not save the watched chats:', err.message); }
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
    /** The chat finished its turn: the watch to report on (null when none); a one-turn watch ends here. */
    turnEnded(id) {
      const w = map.get(id);
      if (!w) return null;
      if (!w.follow) { map.delete(id); save(); }
      w.told = new Set();
      return w;
    },
  };
}
