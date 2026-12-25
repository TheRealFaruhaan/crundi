// Claude Code's own auto-compact window, as it keeps it in its user settings (docs/build/redesign-4.md, 2.5).
//
// Since phase 4 Crundi launches no chat with --autocompact: the window is Claude Code's setting, per model,
// in <config>/settings.json, and Crundi shows it as Claude uses it. Two places change it: a chat's model
// menu, which sends Claude Code's own `/autocompact` (it applies at once and saves here), and Settings ›
// Chats, which writes here what `/autocompact` would write: modelSettings[<model>].autoCompactWindow, a
// token count or the string "auto" (measured on 2.1.347, 2.8). A running chat does not take a write made
// here; it takes it at its next start (2.8 item 9).
//
// The file is the person's own: it is only ever changed by a full read, parse, change of one key and an
// atomic write (temp file in the same folder, mode 0600, then rename) that keeps every other key, the key
// order, the indent and the trailing newline. A file that is not valid JSON is never overwritten.

import { existsSync, readFileSync, statSync, writeFileSync, renameSync, unlinkSync, mkdirSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export const INVALID_SETTINGS = 'Claude Code’s settings file is not valid JSON. Fix it on the server first.';
export const ENV_WINDOW = 'CLAUDE_CODE_AUTO_COMPACT_WINDOW';

/** Claude Code's config folder: CLAUDE_CONFIG_DIR when set, else ~/.claude (USERPROFILE on Windows, through homedir). */
export function configDir() {
  return process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
}
export function settingsFile() { return join(configDir(), 'settings.json'); }

/** 'auto', a whole token count, or null for anything else. */
function windowValue(v) {
  if (v === 'auto') return 'auto';
  const n = typeof v === 'number' ? v : (typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v) : NaN);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

/** The server's own CLAUDE_CODE_AUTO_COMPACT_WINDOW, as a number, or null (it then wins over every setting). */
export function envWindow() {
  const raw = process.env[ENV_WINDOW];
  if (raw === undefined || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

let cache = { file: '', mtimeMs: -1, size: -1, value: null };

/**
 * What Claude Code has saved: { all, models } (all: the top-level autoCompactWindow; models: each model's
 * modelSettings.<full>.autoCompactWindow), or { error } for a file that is not valid JSON. A missing file
 * is empty. Cached by the file's mtime and size.
 * @returns {{all:'auto'|number|null, models:Object<string,'auto'|number>} | {error:string}}
 */
export function readAutocompact() {
  const file = settingsFile();
  let st = null;
  try { st = statSync(file); } catch { st = null; }
  if (!st) { cache = { file, mtimeMs: -1, size: -1, value: null }; return { all: null, models: {} }; }
  if (cache.file === file && cache.mtimeMs === st.mtimeMs && cache.size === st.size && cache.value) return cache.value;
  let value;
  try {
    const d = JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, ''));
    const models = {};
    if (d && d.modelSettings && typeof d.modelSettings === 'object') {
      for (const [k, v] of Object.entries(d.modelSettings)) {
        const w = v && typeof v === 'object' ? windowValue(v.autoCompactWindow) : null;
        if (w !== null) models[k] = w;
      }
    }
    value = { all: d && typeof d === 'object' ? windowValue(d.autoCompactWindow) : null, models };
  } catch {
    value = { error: INVALID_SETTINGS };
  }
  cache = { file, mtimeMs: st.mtimeMs, size: st.size, value };
  return value;
}

/**
 * The window Claude Code gives a model now: its own saved value, else the top-level one, else 'auto'.
 * A file that cannot be read counts as Auto (what Claude Code would fall back to is not ours to guess).
 * @param {string} full
 * @returns {'auto'|number}
 */
export function savedFor(full) {
  const r = readAutocompact();
  if (!r || r.error) return 'auto';
  const k = String(full || '');
  if (Object.prototype.hasOwnProperty.call(r.models, k)) return r.models[k];
  return r.all !== null && r.all !== undefined ? r.all : 'auto';
}

/** Where a model's value comes from: 'model', 'all' or 'none'. */
export function sourceFor(full) {
  const r = readAutocompact();
  if (!r || r.error) return 'none';
  if (Object.prototype.hasOwnProperty.call(r.models, String(full || ''))) return 'model';
  return r.all !== null && r.all !== undefined ? 'all' : 'none';
}

/** The indent a JSON text uses: its first indented line's leading whitespace, else 2. */
function indentOf(text) {
  const m = /\n([ \t]+)["}\]]/.exec(text);
  return m ? m[1] : 2;
}

/**
 * Save one model's window as `/autocompact` would: modelSettings[full].autoCompactWindow = value ('auto'
 * written as the string, D3). Everything else in the file stays as it was.
 * @param {string} full
 * @param {'auto'|number} value
 * @returns {{ok:true} | {ok:false, status:number, error:string}}
 */
export function writeAutocompact(full, value) {
  const k = String(full || '').trim();
  const v = windowValue(value);
  if (!k) return { ok: false, status: 400, error: 'Say which model' };
  if (v === null) return { ok: false, status: 400, error: 'The window is auto, or 100000 to 1000000 tokens' };
  // Through a symlink (a dotfiles manager's settings.json): the link's target is written, the link stays.
  let file = settingsFile();
  try { if (existsSync(file)) file = realpathSync(file); } catch { /* the path as it is */ }
  const dir = dirname(file);
  let text = '';
  if (existsSync(file)) {
    try { text = readFileSync(file, 'utf8'); } catch (e) { return { ok: false, status: 500, error: 'Could not read Claude Code’s settings: ' + e.message }; }
  }
  const bom = text.startsWith('﻿') ? '﻿' : '';
  const body = bom ? text.slice(1) : text;
  let d = {};
  if (body.trim()) {
    try { d = JSON.parse(body); } catch { return { ok: false, status: 409, error: INVALID_SETTINGS }; }
    if (!d || typeof d !== 'object' || Array.isArray(d)) return { ok: false, status: 409, error: INVALID_SETTINGS };
  }
  const ms = d.modelSettings && typeof d.modelSettings === 'object' && !Array.isArray(d.modelSettings) ? d.modelSettings : {};
  const cur = ms[k] && typeof ms[k] === 'object' && !Array.isArray(ms[k]) ? ms[k] : {};
  // Assigning to an existing key keeps its place; a new key goes last, as JSON.stringify writes them.
  ms[k] = { ...cur, autoCompactWindow: v };
  d.modelSettings = ms;
  const nl = body.includes('\r\n') ? '\r\n' : '\n';
  const trailing = !body.trim() ? nl : (/\r?\n$/.test(body) ? nl : '');
  let out = JSON.stringify(d, null, body.trim() ? indentOf(body) : 2);
  if (nl === '\r\n') out = out.replace(/\n/g, '\r\n');
  out = bom + out + trailing;
  const tmp = join(dir, '.settings.json.crundi-' + process.pid + '-' + Date.now() + '.tmp');
  try {
    mkdirSync(dir, { recursive: true });
    // 0600 always (the server's rule for every file it writes atomically; Claude Code keeps it so too).
    writeFileSync(tmp, out, { mode: 0o600 });
    renameSync(tmp, file);
  } catch (e) {
    try { unlinkSync(tmp); } catch { /* nothing was left */ }
    return { ok: false, status: 500, error: 'Could not save Claude Code’s settings: ' + e.message };
  }
  cache = { file: '', mtimeMs: -1, size: -1, value: null };
  return { ok: true };
}
