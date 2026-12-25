// What a new chat starts with, when its launch does not say (docs/build/redesign-3.md, 2.2, D6 and O5).
//
// One record for the server, so every client and every launch agrees: the launcher on the web, the
// compact page and the phone app, and an older client's launcher too (the server applies it when a
// create names no permission mode). Kept in <dataDir>/chat-defaults.json, readable by the owner alone.
//
//   permissionMode  '' (Claude Code's own setting, permissions.defaultMode: today's behaviour), or one of
//                   default (Manual), acceptEdits, plan, auto, dontAsk, bypassPermissions
//   autocompact     '' or 'auto' (Claude Code's own window), or a token count (100000 to 1000000). Kept
//                   readable and stored for a phase 3 client; since phase 4 nothing launches with it: the
//                   window is Claude Code's own setting per model (claude-settings.js, GET/POST
//                   /api/claude-autocompact; docs/build/redesign-4.md, 2.3 and D2)

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, chmodSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** The modes Claude Code takes (the wire's names; "default" is shown as Manual). */
export const PERMISSION_MODES = Object.freeze(['default', 'acceptEdits', 'plan', 'auto', 'dontAsk', 'bypassPermissions']);

/** Auto-compact sizes the clients offer (D13), and the range the server accepts. */
export const AUTOCOMPACT_SIZES = Object.freeze([200_000, 300_000, 400_000, 600_000, 800_000, 1_000_000]);
export const AUTOCOMPACT_MIN = 100_000;
export const AUTOCOMPACT_MAX = 1_000_000;

/**
 * A permission mode as stored: '' for none, the mode itself when it is one Claude Code takes, else null
 * (refused). "manual" (Claude Code 2.1.347's own name for the first mode) is taken as "default".
 */
export function normalMode(v) {
  if (v === undefined || v === null || v === '') return '';
  const s = String(v);
  if (s === 'manual') return 'default';
  return PERMISSION_MODES.includes(s) ? s : null;
}

/**
 * An auto-compact choice as stored: '' (not set), 'auto', or a whole number of tokens in range; null
 * when it is none of these. A number may come as a string ("400000").
 */
export function normalAutocompact(v) {
  if (v === undefined || v === null || v === '') return '';
  if (v === 'auto') return 'auto';
  const n = typeof v === 'number' ? v : /^\d+$/.test(String(v)) ? Number(v) : NaN;
  if (!Number.isInteger(n) || n < AUTOCOMPACT_MIN || n > AUTOCOMPACT_MAX) return null;
  return n;
}

/**
 * The launch flag for an auto-compact choice, or [] for none. Unused for chat launches since phase 4 (2.3);
 * a factory employee given its own size launches with it (phase 7a, claude-ui create's launchAutocompact).
 */
export function autocompactArgs(v) {
  const a = normalAutocompact(v);
  if (a === '' || a === null) return [];
  return ['--autocompact', String(a)];
}

/**
 * The permission flags a chat is launched with (2.2, O7). Every chat, the
 * owner's, a collaborator's and a factory step's, gets
 * --allow-dangerously-skip-permissions, so Bypass checks can be switched on
 * later; only the owner may switch a collaborator's chat into it (the 403 in
 * setPermissionMode). Not where Claude Code refuses the flag (`blocked`, as
 * root). An older launcher's skipPermissions still launches the owner's chat
 * with --dangerously-skip-permissions (a collaborator never gets that one).
 */
export function launchPermissionArgs({ blocked = '', skipPermissions = false, collaborator = false } = {}) {
  if (skipPermissions && !collaborator) return ['--dangerously-skip-permissions'];
  return blocked ? [] : ['--allow-dangerously-skip-permissions'];
}

/**
 * @param {{ file: string }} o
 */
export function createChatDefaults({ file }) {
  let rec = { permissionMode: '', autocompact: '' };
  try {
    if (existsSync(file)) {
      const d = JSON.parse(readFileSync(file, 'utf8')) || {};
      const pm = normalMode(d.permissionMode);
      const ac = normalAutocompact(d.autocompact);
      rec = { permissionMode: pm === null ? '' : pm, autocompact: ac === null ? '' : ac };
    }
  } catch { /* a broken file reads as nothing set */ }
  const listeners = new Set();

  function save() {
    mkdirSync(dirname(file), { recursive: true });
    const tmp = file + '.tmp';
    writeFileSync(tmp, JSON.stringify(rec, null, 2) + '\n', { mode: 0o600 });
    renameSync(tmp, file);
    try { chmodSync(file, 0o600); } catch { /* Windows: no modes */ }
  }

  return {
    get() { return { ...rec }; },
    /**
     * Change either field (or both). Refuses the whole change when a field is not one it takes.
     * @returns {{ok:true, permissionMode:string, autocompact:string|number} | {ok:false, error:string}}
     */
    set(patch) {
      const p = patch && typeof patch === 'object' ? patch : {};
      const has = (k) => Object.prototype.hasOwnProperty.call(p, k);
      if (!has('permissionMode') && !has('autocompact')) return { ok: false, error: 'Give permissionMode or autocompact' };
      const next = { ...rec };
      if (has('permissionMode')) {
        const m = normalMode(p.permissionMode);
        if (m === null) return { ok: false, error: `Unknown permission mode "${String(p.permissionMode)}"` };
        next.permissionMode = m;
      }
      if (has('autocompact')) {
        const a = normalAutocompact(p.autocompact);
        if (a === null) return { ok: false, error: `Auto-compact is "auto" or a number of tokens from ${AUTOCOMPACT_MIN} to ${AUTOCOMPACT_MAX}` };
        next.autocompact = a;
      }
      const changed = JSON.stringify(next) !== JSON.stringify(rec);
      rec = next;
      if (changed) {
        try { save(); } catch (err) { return { ok: false, error: 'Could not save: ' + err.message }; }
        for (const cb of listeners) { try { cb({ ...rec }); } catch { /* a listener's problem */ } }
      }
      return { ok: true, ...rec };
    },
    onChange(cb) { if (typeof cb === 'function') listeners.add(cb); return () => listeners.delete(cb); },
  };
}

let shared = null;
/** The one record for this server, in config.dataDir. */
export function chatDefaults(dataDir) {
  if (!shared) shared = createChatDefaults({ file: join(dataDir, 'chat-defaults.json') });
  return shared;
}
