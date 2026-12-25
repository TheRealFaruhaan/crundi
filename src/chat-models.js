// The models a chat can switch to, and how much each one holds (docs/build/redesign-3.md, 2.3 and D5).
//
// The list comes from Claude Code itself: the answer to `initialize` carries `models`, which is the
// signed-in account's own list (value, displayName, description, supportedEffortLevels, and `overflow`
// for the older ones Claude Code keeps out of its own picker). The server keeps the latest list it was
// given, in memory and on disk, so a client asking before any chat has started this time still gets it.
// Before any chat has ever started here, FALLBACK_MODELS stands in (the same four, in the same words).
//
// MODEL_WINDOWS is the context window of each model, for the context meter (and phase 4's gauge).

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** Effort levels, lowest first, as Claude Code names them. */
export const EFFORT_LEVELS = Object.freeze(['low', 'medium', 'high', 'xhigh', 'max']);

/**
 * The menu's models before Claude Code has said which the account has: today's four, in Claude Code's
 * own words (2.7), Fable first (fableFirst). `id` is the alias Claude Code takes (`--model`, set_model); `full` the model.
 */
export const FALLBACK_MODELS = Object.freeze([
  Object.freeze({ id: 'fable', full: 'claude-fable-5-2', name: 'Fable 5.2', description: 'For your toughest challenges', efforts: EFFORT_LEVELS }),
  Object.freeze({ id: 'opus', full: 'claude-opus-5-5', name: 'Opus 5.5', description: 'For complex work and everyday tasks', efforts: EFFORT_LEVELS }),
  Object.freeze({ id: 'sonnet', full: 'claude-sonnet-5-5', name: 'Sonnet 5.5', description: 'Most efficient for simpler tasks', efforts: EFFORT_LEVELS }),
  Object.freeze({ id: 'haiku', full: 'claude-haiku-5-5', name: 'Haiku 5.5', description: 'Fastest for quick answers', efforts: EFFORT_LEVELS }),
]);

/**
 * Context windows, by model id pattern (the full id, an alias, or a display name). First match wins.
 * Current Opus, Sonnet and Haiku 5.5 and Fable hold 1M; Haiku 4.5 holds 200k.
 */
export const MODEL_WINDOWS = Object.freeze([
  Object.freeze({ match: /haiku[-_ .]?4/i, window: 200_000 }),
  Object.freeze({ match: /fable/i, window: 1_000_000 }),
  Object.freeze({ match: /(opus|sonnet|haiku)[-_ .]?5/i, window: 1_000_000 }),
  // An alias alone ('opus', 'sonnet', 'haiku') is the current model of that family.
  Object.freeze({ match: /^(opus|sonnet|haiku|fable|default)(\[1m\])?$/i, window: 1_000_000 }),
  Object.freeze({ match: /\[1m\]$/i, window: 1_000_000 }),
]);

/** The context window of a model (its full id or alias), or 0 when it is not known. */
export function windowOf(modelId) {
  const id = String(modelId || '').trim();
  if (!id) return 0;
  for (const w of MODEL_WINDOWS) if (w.match.test(id)) return w.window;
  return 0;
}

/**
 * A model's name as people read it, with its version ("Opus 5.5"), whatever the list's source: worked out
 * from the full id first (`claude-haiku-4-5-20251001` is "Haiku 4.5", `claude-fable-5-2` "Fable 5.2"; an
 * alias goes through the list's `full`), so Claude Code's own list, whose names are bare ("Opus"), does not
 * drop the version. Else the list's name when it carries one, else the description's leading name
 * ("Opus 5.5 · ..."), else the list's bare name, else ''. Phase 4 (docs/build/redesign-4.md, 2.2): the
 * parked card's gauge, the chooser's rows and Settings' per-model rows.
 * @param {string} modelId
 * @param {Array<{id:string, full?:string, name?:string, description?:string}>} [list]
 */
export function nameOf(modelId, list) {
  const id = String(modelId || '').trim();
  if (!id || id === '<synthetic>') return '';
  const src = Array.isArray(list) && list.length ? list : FALLBACK_MODELS;
  const known = src.find((m) => m && (m.full === id || m.id === id))
    || FALLBACK_MODELS.find((m) => m.full === id || m.id === id);
  const fromId = (x) => {
    const m = /^claude-(opus|sonnet|haiku|fable)-(\d+)(?:-(\d{1,2}))?(?:-\d{6,})?(?:\[1m\])?$/i.exec(String(x || ''));
    if (!m) return '';
    const fam = m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase();
    return fam + ' ' + m[2] + (m[3] !== undefined ? '.' + m[3] : '');
  };
  const byId = fromId(id) || (known ? fromId(known.full) : '');
  if (byId) return byId;
  if (!known) return '';
  const name = String(known.name || '');
  if (/\d/.test(name)) return name;
  const lead = /^((?:Opus|Sonnet|Haiku|Fable)\s+\d+(?:\.\d+)?)\b/i.exec(String(known.description || ''));
  if (lead) return lead[1];
  return name;
}

/** "claude-opus-5-5" from an alias the list knows, else the id as given. */
function fullOf(id, list) {
  const m = (list || []).find((x) => x.id === id);
  return m ? m.full : id;
}

/**
 * Fable first, the rest in their own order (the owner's rule: Fable heads the model menu on every client,
 * whichever model is the default or chosen). A new array; the entries are not copied.
 * @template {{id:string, full?:string}} T
 * @param {T[]} list
 * @returns {T[]}
 */
export function fableFirst(list) {
  const isFable = (m) => /fable/i.test(String((m && m.id) || '') + ' ' + String((m && m.full) || ''));
  const arr = Array.isArray(list) ? list : [];
  return arr.filter(isFable).concat(arr.filter((m) => !isFable(m)));
}

/**
 * Claude Code's `initialize` answer's models, as the menu lists them: without `default` (the same model
 * as one of the others, under another name) and without the `overflow` ones (older models Claude Code
 * keeps out of its own picker), in Claude Code's order with Fable moved first. Anything without a value is dropped.
 * @param {Array<{value:string, resolvedModel?:string, displayName?:string, description?:string, supportedEffortLevels?:string[], overflow?:boolean}>} models
 */
export function modelsFromInit(models) {
  if (!Array.isArray(models)) return [];
  const out = [];
  for (const m of models) {
    if (!m || typeof m !== 'object') continue;
    const id = String(m.value || '').trim();
    if (!id || id === 'default' || m.overflow) continue;
    if (out.some((x) => x.id === id)) continue;
    const fallback = FALLBACK_MODELS.find((x) => x.id === id);
    const efforts = Array.isArray(m.supportedEffortLevels) ? m.supportedEffortLevels.filter((e) => EFFORT_LEVELS.includes(e)) : [];
    out.push({
      id,
      full: String(m.resolvedModel || m.model || (fallback ? fallback.full : id)),
      name: String(m.displayName || (fallback ? fallback.name : id)),
      description: String(m.description || ''),
      efforts: efforts.length ? efforts : [],
    });
  }
  return fableFirst(out);
}

/**
 * The server's copy of the list, kept in <dataDir>/chat-models.json.
 * @param {{ file: string }} o
 */
export function createModelStore({ file }) {
  let models = null;     // the latest list from Claude Code, or null (then the fallback)
  let savedAt = 0;
  // What Claude Code said about each model's auto-compaction (phase 4, 2.2 and 2.8 item 9), by full id:
  // { buffer: the autocompact buffer, autoMax: the window Auto uses, at: when last changed }.
  let limits = {};
  try {
    if (existsSync(file)) {
      const d = JSON.parse(readFileSync(file, 'utf8'));
      if (d && Array.isArray(d.models) && d.models.length) { models = d.models; savedAt = Number(d.savedAt) || 0; }
      if (d && d.limits && typeof d.limits === 'object' && !Array.isArray(d.limits)) limits = d.limits;
    }
  } catch { models = null; }

  function write() {
    try {
      mkdirSync(dirname(file), { recursive: true });
      const tmp = file + '.tmp';
      writeFileSync(tmp, JSON.stringify({ savedAt, models, limits }, null, 2), { mode: 0o600 });
      renameSync(tmp, file);
    } catch { /* the list still serves from memory */ }
  }

  const listeners = new Set();
  return {
    /** The list a client shows, with each model's window. */
    list() {
      // fableFirst again: a list saved by an older server is in Claude Code's own order.
      const src = fableFirst(models && models.length ? models : FALLBACK_MODELS);
      return {
        // The versioned name ("Opus 5.5") whatever the list's source: Claude Code's own names are bare ("Opus").
        models: src.map((m) => ({ ...m, name: nameOf(m.full || m.id, src) || m.name, efforts: [...(m.efforts || [])], window: windowOf(m.full) || windowOf(m.id) })),
        source: models && models.length ? 'claude' : 'fallback',
        savedAt,
      };
    },
    /** A model the list knows, by alias or full id. */
    find(id) {
      const src = models && models.length ? models : FALLBACK_MODELS;
      const k = String(id || '');
      return src.find((m) => m.id === k || m.full === k) || null;
    },
    fullOf(id) { return fullOf(String(id || ''), models && models.length ? models : FALLBACK_MODELS); },
    /**
     * An `initialize` answer's models. Saved (and listeners told) only when the list is different.
     * @returns {boolean} whether it changed
     */
    noteInit(raw) {
      const next = modelsFromInit(raw);
      if (!next.length) return false;
      if (models && JSON.stringify(models) === JSON.stringify(next)) return false;
      models = next;
      savedAt = Date.now();
      write();
      for (const cb of listeners) { try { cb(this.list()); } catch { /* a listener's problem */ } }
      return true;
    },
    onChange(cb) { if (typeof cb === 'function') listeners.add(cb); return () => listeners.delete(cb); },
    /** "Opus 5.5" for a model id (see nameOf), by this server's list. */
    nameOf(id) { return nameOf(id, models && models.length ? models : FALLBACK_MODELS); },
    /** What has been learnt of a model's auto-compaction, or null. */
    limitsOf(full) { const k = String(full || ''); return limits[k] ? { ...limits[k] } : null; },
    /**
     * Learn a model's autocompact buffer and Auto window from a get_context_usage answer (2.2).
     * Written to disk only when a value changes.
     * @param {string} full
     * @param {{buffer?:number, autoMax?:number}} o
     * @returns {boolean} whether anything changed
     */
    noteLimits(full, o = {}) {
      const k = String(full || '').trim();
      if (!k || k === '<synthetic>') return false;
      const cur = limits[k] || {};
      const next = { ...cur };
      const b = Number(o.buffer), a = Number(o.autoMax);
      if (Number.isFinite(b) && b > 0) next.buffer = Math.round(b);
      if (Number.isFinite(a) && a > 0) next.autoMax = Math.round(a);
      if (next.buffer === cur.buffer && next.autoMax === cur.autoMax) return false;
      next.at = Date.now();
      limits = { ...limits, [k]: next };
      write();
      return true;
    },
    /**
     * Where a conversation on this model compacts (D6): its window (the saved size, capped at the model's
     * window, or Auto's learnt window when the saved value is Auto) less the model's buffer. 0 when either
     * part is not known.
     * @param {string} full
     * @param {'auto'|number|null|undefined} saved
     */
    pointOf(full, saved) {
      const k = String(full || '');
      // By its full id; an alias ('opus') finds the full one through the list.
      const l = limits[k] || limits[this.fullOf(k)] || {};
      const win = windowOf(k) || windowOf(this.fullOf(k));
      const W = typeof saved === 'number' && saved > 0 ? (win ? Math.min(saved, win) : saved) : (Number(l.autoMax) || 0);
      const buffer = Number(l.buffer) || 0;
      return W && buffer ? Math.max(0, W - buffer) : 0;
    },
  };
}

let shared = null;
/** The one store for this server, in config.dataDir. */
export function modelStore(dataDir) {
  if (!shared) shared = createModelStore({ file: join(dataDir, 'chat-models.json') });
  return shared;
}
/** The store modelStore() made, or null before the server made one (a test without a data folder). */
export function currentModelStore() { return shared; }
