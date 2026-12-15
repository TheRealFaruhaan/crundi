/**
 * project-store.js — Simple project registry for Crundi.
 *
 * Projects are stored in data/projects.json as { alias: { path, name } }.
 * Also supports auto-discovery from PROJECTS_DIR.
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, statSync, copyFileSync, renameSync, rmSync } from 'fs';
import { join } from 'path';
import { config } from './config.js';

const FILE = () => join(config.dataDir, 'projects.json');
// Custom sidebar order (array of aliases). Kept separate from the registry so it
// also works for auto-discovered projects and doesn't pollute projects.json.
const ORDER_FILE = () => join(config.dataDir, 'project-order.json');

function ensureDataDir() {
  if (!existsSync(config.dataDir)) mkdirSync(config.dataDir, { recursive: true });
}

function loadOrder() {
  const file = ORDER_FILE();
  if (!existsSync(file)) return [];
  try { const a = JSON.parse(readFileSync(file, 'utf-8')); return Array.isArray(a) ? a.map(s => String(s).toLowerCase()) : []; } catch { return []; }
}

/** Persist the preferred sidebar order (array of aliases). */
export function setProjectOrder(aliases) {
  if (!Array.isArray(aliases)) return { ok: false, error: 'order must be an array' };
  ensureDataDir();
  writeFileSync(ORDER_FILE(), JSON.stringify(aliases.map(s => String(s).toLowerCase()), null, 2), { mode: 0o600 });
  return { ok: true };
}

// Each project's own icon: the full path of the file found in its folder, or
// '' where it was looked for and there is none. Kept beside the registry for
// the reason the order is: most projects are folders found by themselves, and
// writing one into projects.json would turn it into a registered project.
const ICONS_FILE = () => join(config.dataDir, 'project-icons.json');
let iconsCache = null;
function loadIcons() {
  if (iconsCache) return iconsCache;
  const file = ICONS_FILE();
  try { const o = existsSync(file) ? JSON.parse(readFileSync(file, 'utf-8')) : {}; iconsCache = o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch { iconsCache = {}; }
  return iconsCache;
}

/** The stored icon path of a project: a path, '' for "looked, none", undefined for "never looked". */
export function getProjectIconFile(alias) {
  const v = loadIcons()[String(alias || '').toLowerCase()];
  return typeof v === 'string' ? v : undefined;
}

/** Record what was found for a project. Written only when it differs. */
export function setProjectIconFile(alias, file) {
  const key = String(alias || '').toLowerCase();
  if (!key) return false;
  const icons = loadIcons();
  const next = String(file || '');
  if (icons[key] === next) return false;
  icons[key] = next;
  ensureDataDir();
  try { writeFileSync(ICONS_FILE(), JSON.stringify(icons, null, 2), { mode: 0o600 }); } catch { /* it is found again next time */ }
  return true;
}

/** Forget what was found for a project, so its folder is searched again. */
export function clearProjectIconFile(alias) {
  const key = String(alias || '').toLowerCase();
  const icons = loadIcons();
  if (!key || !(key in icons)) return false;
  delete icons[key];
  ensureDataDir();
  try { writeFileSync(ICONS_FILE(), JSON.stringify(icons, null, 2), { mode: 0o600 }); } catch { /* searched again anyway, on the next look */ }
  return true;
}

// Each project's own icon, uploaded by the owner: { file, type, size,
// mtimeMs, sha1 }, the file a plain name in <dataDir>/project-icons/
// (project-icon.js saveOwnIcon). A file of its own, not the found-icon cache
// above: that one is a guess and is redone at will; this is the owner's
// choice and stays until they remove it. Read once and kept, like the cache,
// and read again if the data folder moves (as it does between tests).
const OWN_ICONS_FILE = () => join(config.dataDir, 'project-icons-own.json');
let ownCache = null, ownCacheFile = '';
function loadOwnIcons() {
  const file = OWN_ICONS_FILE();
  if (ownCache && ownCacheFile === file) return ownCache;
  ownCacheFile = file;
  try { const o = existsSync(file) ? JSON.parse(readFileSync(file, 'utf-8')) : {}; ownCache = o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch { ownCache = {}; }
  return ownCache;
}

/** A project's own icon record, or undefined when it has none. */
export function getOwnIcon(alias) {
  const v = loadOwnIcons()[String(alias || '').toLowerCase()];
  return v && typeof v === 'object' && typeof v.file === 'string' ? v : undefined;
}

/** Set (a record) or clear (null) a project's own icon. */
export function setOwnIcon(alias, rec) {
  const key = String(alias || '').toLowerCase();
  if (!key) return false;
  const own = loadOwnIcons();
  if (!rec && !(key in own)) return false;
  // The next record set, written whole (a temporary file, then renamed: a
  // write cut short never leaves a torn file), and only then made the one
  // in memory. A write that throws leaves both as they were.
  const next = { ...own };
  if (rec) next[key] = { file: rec.file, type: rec.type, size: rec.size, mtimeMs: rec.mtimeMs, sha1: rec.sha1 };
  else delete next[key];
  ensureDataDir();
  const file = OWN_ICONS_FILE();
  const tmp = file + '.' + process.pid + '.tmp';
  try {
    writeFileSync(tmp, JSON.stringify(next, null, 2), { mode: 0o600 });
    renameSync(tmp, file);
  } catch (e) { try { rmSync(tmp, { force: true }); } catch { /* gone */ } throw e; }
  ownCache = next;
  return true;
}

function load() {
  const file = FILE();
  if (!existsSync(file)) return {};
  try { return JSON.parse(readFileSync(file, 'utf-8')); } catch { return {}; }
}

function save(map) {
  ensureDataDir();
  writeFileSync(FILE(), JSON.stringify(map, null, 2), { mode: 0o600 });
}

/** Normalize entry — old format was just a string path. */
function normalize(alias, entry) {
  if (typeof entry === 'string') return { alias, path: entry, name: alias, systemPrompt: '' };
  return {
    alias, path: entry.path, name: entry.name || alias,
    systemPrompt: typeof entry.systemPrompt === 'string' ? entry.systemPrompt : '',
  };
}

/**
 * List all projects as an array of { alias, path, name }.
 * Merges registered projects with auto-discovered ones from PROJECTS_DIR.
 */
export function listProjects() {
  const registered = load();
  const result = {};

  // Auto-discovered projects from PROJECTS_DIR
  if (config.projectsDir && existsSync(config.projectsDir)) {
    try {
      for (const entry of readdirSync(config.projectsDir)) {
        const fullPath = join(config.projectsDir, entry);
        if (statSync(fullPath).isDirectory()) {
          const alias = entry.toLowerCase();
          result[alias] = { alias, path: fullPath, name: entry };
        }
      }
    } catch { /* skip */ }
  }

  // Registered projects override auto-discovered ones
  for (const [alias, entry] of Object.entries(registered)) {
    result[alias] = normalize(alias, entry);
  }

  // Apply the user's custom sidebar order; anything not in the order list falls
  // to the end, alphabetically by name.
  const order = loadOrder();
  const rank = (a) => { const i = order.indexOf(a.alias); return i === -1 ? Infinity : i; };
  for (const p of Object.values(result)) { p.iconFile = getProjectIconFile(p.alias) || ''; p.iconOwn = getOwnIcon(p.alias) || null; }
  return Object.values(result).sort((a, b) => {
    const d = rank(a) - rank(b);
    return d !== 0 ? d : String(a.name).localeCompare(String(b.name));
  });
}

/** Get a single project by alias. Returns { alias, path, name } or null. */
export function getProject(alias) {
  const key = String(alias).toLowerCase();

  // Check registered first
  const map = load();
  if (map[key]) return { ...normalize(key, map[key]), iconFile: getProjectIconFile(key) || '', iconOwn: getOwnIcon(key) || null };

  // Check auto-discovered
  if (config.projectsDir && existsSync(config.projectsDir)) {
    try {
      for (const entry of readdirSync(config.projectsDir)) {
        if (entry.toLowerCase() === key) {
          const fullPath = join(config.projectsDir, entry);
          if (statSync(fullPath).isDirectory()) {
            return { alias: key, path: fullPath, name: entry, iconFile: getProjectIconFile(key) || '', iconOwn: getOwnIcon(key) || null };
          }
        }
      }
    } catch { /* skip */ }
  }

  return null;
}

/**
 * Get project mode configuration.
 * @returns {{ mode: 'single'|'multi', projectsDir: string }}
 */
export function getProjectMode() {
  return { mode: config.projectMode, projectsDir: config.projectsDir };
}

/**
 * Register or update a project.
 * @param {string} alias
 * @param {string} path
 * @param {string} [name]
 * @param {{ create?: boolean }} [opts] — if create is true and path doesn't exist, mkdir it
 * @returns {{ ok: boolean, error?: string }}
 */
export function registerProject(alias, path, name, opts = {}) {
  const key = String(alias).toLowerCase();
  if (!key) return { ok: false, error: 'Alias is required' };
  if (!path) return { ok: false, error: 'Path is required' };
  if (opts.create && !existsSync(path)) {
    try {
      mkdirSync(path, { recursive: true });
    } catch (err) {
      return { ok: false, error: 'Failed to create directory: ' + err.message };
    }
  }
  const map = load();
  // Keep whatever else the entry carries. Editing a project's path or name
  // through the UI re-registers it, and rebuilding the object from scratch here
  // would silently drop the project's system prompt — with no error, and no
  // sign of it until someone noticed the model had stopped following it.
  const prev = typeof map[key] === 'object' && map[key] ? map[key] : {};
  map[key] = { ...prev, path, name: name || key };
  save(map);
  return { ok: true };
}

/**
 * Set (or clear, with '') a project's own system-prompt layer.
 *
 * Auto-discovered projects have no registry entry, so giving one a prompt
 * registers it — otherwise the prompt would have nowhere to live and the save
 * would appear to work and then vanish on the next read.
 */
export function setProjectSystemPrompt(alias, text) {
  const key = String(alias || '').toLowerCase();
  if (!key) return { ok: false, error: 'Alias is required' };
  const map = load();
  let entry = map[key];
  if (typeof entry === 'string') entry = { path: entry, name: key };
  if (!entry) {
    const found = getProject(key);
    if (!found) return { ok: false, error: `Project "${alias}" not found` };
    entry = { path: found.path, name: found.name };
  }
  const clean = String(text == null ? '' : text).replace(/\r\n?/g, '\n').trim();
  if (clean) entry.systemPrompt = clean;
  else delete entry.systemPrompt;
  map[key] = entry;
  save(map);
  return { ok: true };
}

/**
 * Remove a project from Crundi's registry. Files on disk are never touched —
 * this only drops our reference. Only registered (manually added) projects can
 * be removed; auto-discovered projects under PROJECTS_DIR are not removable
 * since they'd simply reappear on the next scan.
 */
export function removeProject(alias) {
  const key = String(alias).toLowerCase();
  const map = load();
  if (!map[key]) return { ok: false, error: 'Project not found in registry (auto-discovered projects can\'t be removed)' };
  delete map[key];
  save(map);
  return { ok: true };
}

/**
 * Import projects from old app data.
 * Old format: { "alias": "C:\\path" } or { "alias": { path, name } }
 */
export function importFromOldData(oldDataDir) {
  const oldFile = join(oldDataDir, 'data', 'projects.json');
  if (!existsSync(oldFile)) return { ok: false, error: 'No projects.json in old data' };
  try {
    const old = JSON.parse(readFileSync(oldFile, 'utf-8'));
    const map = load();
    let imported = 0;
    for (const [alias, entry] of Object.entries(old)) {
      if (map[alias]) continue; // don't overwrite existing
      if (typeof entry === 'string') {
        map[alias] = { path: entry, name: alias };
      } else if (entry?.path) {
        map[alias] = { path: entry.path, name: entry.name || alias };
      } else continue;
      imported++;
    }
    if (imported > 0) save(map);
    return { ok: true, imported };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

/**
 * Import services from old app data.
 */
export function importServicesFromOldData(oldDataDir) {
  const oldFile = join(oldDataDir, 'data', 'services.json');
  const newFile = join(config.dataDir, 'services.json');
  if (!existsSync(oldFile)) return { ok: false, error: 'No services.json in old data' };
  if (existsSync(newFile)) return { ok: false, error: 'services.json already exists' };
  try {
    ensureDataDir();
    copyFileSync(oldFile, newFile);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}
