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
  try {
    if (existsSync(file)) {
      const d = JSON.parse(readFileSync(file, 'utf8'));
      if (d && Array.isArray(d.models) && d.models.length) { models = d.models; savedAt = Number(d.savedAt) || 0; }
    }
  } catch { models = null; }

  const listeners = new Set();
  return {
    /** The list a client shows, with each model's window. */
    list() {
      // fableFirst again: a list saved by an older server is in Claude Code's own order.
      const src = fableFirst(models && models.length ? models : FALLBACK_MODELS);
      return {
        models: src.map((m) => ({ ...m, efforts: [...(m.efforts || [])], window: windowOf(m.full) || windowOf(m.id) })),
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
      try {
        mkdirSync(dirname(file), { recursive: true });
        const tmp = file + '.tmp';
        writeFileSync(tmp, JSON.stringify({ savedAt, models }, null, 2), { mode: 0o600 });
        renameSync(tmp, file);
      } catch { /* the list still serves from memory */ }
      for (const cb of listeners) { try { cb(this.list()); } catch { /* a listener's problem */ } }
      return true;
    },
    onChange(cb) { if (typeof cb === 'function') listeners.add(cb); return () => listeners.delete(cb); },
  };
}

let shared = null;
/** The one store for this server, in config.dataDir. */
export function modelStore(dataDir) {
  if (!shared) shared = createModelStore({ file: join(dataDir, 'chat-models.json') });
  return shared;
}
