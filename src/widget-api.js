/**
 * widget-api.js — the two doors into widgets: the page's HTTP routes and
 * Claude's MCP tools. Kept out of webapp.js, which only forwards to here.
 *
 * Owner only. Collaborators get neither the routes nor the tools: a widget can
 * be bound to commands and to files, and nothing about the collaborator
 * sandbox has been thought through for that yet.
 */

import { watch as fsWatch, readFileSync, existsSync, createReadStream, statSync, lstatSync, mkdirSync, openSync, writeSync, closeSync, chmodSync, writeFileSync, renameSync, constants as fsConst } from 'node:fs';
import { join, dirname } from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import * as store from './widget-store.js';
import { createWidgetSources } from './widget-sources.js';
import { buildDoc, FRAMES, tokenList } from './widget-doc.js';
import { DS_TOKEN_NAMES } from './design-system.js';
import { renderWidget, describeRender, takeHarnessPage, renderSupported } from './widget-render.js';
import { servesNative, refusesNative, lintNative, problemText, writeActionPlan, componentsGuide, NATIVE_WIDGETS, NATIVE_OFF_ERROR } from './widget-native.js';
import { getSettings as voiceSettings } from './voice/settings.js';
import { isVoiceModel } from './voice/tts.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

/** Crundi tools a widget's button may be wired to. Deliberately short. */
export const ACTION_TOOLS = new Set([
  'kanban_add_task', 'kanban_update_task', 'kanban_move_task', 'kanban_add_todo', 'kanban_update_todo',
  'start_service', 'stop_service', 'restart_service', 'schedule_set_enabled', 'send_message_to_user',
]);

const shq = (s) => "'" + String(s == null ? '' : s).replace(/'/g, "'\\''") + "'";

/** Fill {{name}} in a template. `quote` wraps each value for a shell. */
export function fillTemplate(tpl, params, quote = false) {
  return String(tpl || '').replace(/\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/g, (_m, k) => {
    const v = params && Object.prototype.hasOwnProperty.call(params, k) ? params[k] : '';
    const s = typeof v === 'object' ? JSON.stringify(v) : String(v == null ? '' : v);
    return quote ? shq(s) : s;
  });
}

function fillArgs(value, params) {
  if (typeof value === 'string') {
    // "{{x}}" alone keeps x's type (a number stays a number).
    const whole = /^\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}$/.exec(value);
    if (whole) return params ? params[whole[1]] : undefined;
    return fillTemplate(value, params);
  }
  if (Array.isArray(value)) return value.map((v) => fillArgs(v, params));
  if (value && typeof value === 'object') { const o = {}; for (const [k, v] of Object.entries(value)) o[k] = fillArgs(v, params); return o; }
  return value;
}

/** Set one key of an object: "a.b.c" walks (and makes) objects on the way; a key that is not an object there is replaced. */
function setDotted(obj, key, value) {
  const parts = String(key).split('.').filter(Boolean).slice(0, 12);
  if (parts.some((k) => k === '__proto__' || k === 'constructor' || k === 'prototype')) throw new Error('that key cannot be set');
  let o = obj;
  for (const k of parts.slice(0, -1)) {
    if (!o[k] || typeof o[k] !== 'object' || Array.isArray(o[k])) o[k] = {};
    o = o[k];
  }
  o[parts[parts.length - 1]] = value === undefined ? null : value;
}

/** Is Crundi's own voice (Cru's, Deepgram) set up? A native widget's speak action uses it then, else the device's. */
export function crundiVoiceReady() {
  try { const v = voiceSettings(); return !!(v && v.deepgramKey && isVoiceModel(v.ttsVoice)); } catch { return false; }
}

/** A request body of at most `max` bytes, or null when it is larger (the rest is not read). */
function readCapped(req, max) {
  return new Promise((resolve) => {
    const parts = [];
    let n = 0, over = false;
    req.on('data', (c) => { if (over) return; n += c.length; if (n > max) { over = true; parts.length = 0; req.pause(); resolve(null); return; } parts.push(c); });
    req.on('end', () => { if (!over) { const b = Buffer.concat(parts); parts.length = 0; resolve(b.toString('utf8')); } });
    req.on('error', () => { if (!over) { over = true; resolve(null); } });
  });
}

/** A filename* value (RFC 5987): UTF-8, every byte outside attr-char percent-encoded (encodeURIComponent leaves ' ( ) * as they are). */
export function rfc5987(name) {
  return encodeURIComponent(String(name)).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}

/** One byte range of a file ("bytes=0-1023", "bytes=500-", "bytes=-500"), or null for the whole file. */
export function byteRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header || '').trim());
  if (!m || (!m[1] && !m[2])) return null;
  let start, end;
  if (!m[1]) { const n = Number(m[2]); if (!n) return { bad: true }; start = Math.max(0, size - n); end = size - 1; }
  else { start = Number(m[1]); end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1; }
  if (!(start <= end) || start >= size) return { bad: true };
  return { start, end };
}

/** What the frame's --accent and --mono are (the design system's Kit), when kit.css does not say. */
const FRAME_NEW_VALUES = { '--accent': '#8b8ef5', '--mono': '"Geist Mono", ui-monospace, "Cascadia Code", monospace' };

function readKitCss() {
  try { return readFileSync(join(__dirname, 'widget-runtime', 'kit.css'), 'utf8'); } catch { return ''; }
}

/**
 * The first `:root { … }` rule of kit.css: the values the old names take
 * inside a frame (docs/build/redesign-6.md 1.1). Name -> value.
 */
export function kitAliases(kitCss) {
  const m = /:root\s*\{([^}]*)\}/.exec(String(kitCss || '').replace(/\/\*[\s\S]*?\*\//g, ''));
  const out = {};
  if (m) for (const d of m[1].matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) out[d[1]] = d[2].trim();
  return out;
}

/**
 * The token lines the authoring guide lists, as a frame sees them: the design
 * system's names first (with --accent and --mono, which a frame has at their
 * new values), then the older names, which every existing widget uses and the
 * kit keeps as aliases. The app's layout sizes are not a widget's business.
 * Until kit.css opens with its alias block the frame has the old values, so
 * the guide lists the old names only, as it did before phase 6.
 * @param {{name:string, value:string}[]} tokens   the page's first token block
 * @param {Record<string,string>} [aliases]        kitAliases(kit.css); read from the file when not given
 */
export function guideTokenLines(tokens, aliases = kitAliases(readKitCss())) {
  const layout = (n) => /^--(sidebar|topbar)/.test(n);
  if (!Object.keys(aliases).length) return tokens.filter((t) => !layout(t.name) && !DS_TOKEN_NAMES.includes(t.name)).map((t) => `${t.name}: ${t.value}`).join('\n');
  const value = Object.fromEntries(tokens.map((t) => [t.name, t.value]));
  const line = (n) => `${n}: ${aliases[n] || FRAME_NEW_VALUES[n] || value[n]}`;
  const fresh = [...DS_TOKEN_NAMES, '--accent', '--mono'];
  const now = fresh.filter((n) => aliases[n] || FRAME_NEW_VALUES[n] || value[n]).map(line);
  const old = [...new Set([...tokens.map((t) => t.name), ...Object.keys(aliases)])]
    .filter((n) => !fresh.includes(n) && !layout(n) && !/-rgb$/.test(n)).map(line);
  return now.join('\n') + (old.length ? '\n\nOlder names, kept as aliases (existing widgets use them; write new ones with the names above):\n' + old.join('\n') : '');
}

/**
 * @param {object} deps
 * @param {(event:string, data:object)=>void} deps.broadcast   owner pages only
 * @param {object} deps.claudeUi
 * @param {()=>string} deps.baseUrl       loopback URL of this server
 * @param {(tool:string, args:object)=>Promise<object>} deps.callTool
 * @param {Record<string,Function>} deps.crundi   readers for the crundi source
 */
// A manifest's chip, checked as widget_open's is (cleanChip). A native widget's face (chip.view) is not in the list:
// a client draws it from the doc's chipView, and chipLive says there is one.
function chipOf(chip) { return store.cleanChip(chip); }

export function createWidgetApi({ broadcast, claudeUi, baseUrl, callTool, crundi = {} }) {
  const tell = (alias, id, kind, extra = {}) => broadcast('widget', { project: store.projectKey(alias), id, kind, ...extra });

  // Data changes arrive in bursts (a log tail, a busy chat). One ping per
  // source every 250 ms is plenty: the page fetches the latest value anyway.
  const pending = new Map();
  const sources = createWidgetSources({
    claudeUi, crundi,
    onChange: (alias, id, source) => {
      const k = store.projectKey(alias) + '/' + id + '/' + source;
      if (pending.has(k)) return;
      pending.set(k, setTimeout(() => { pending.delete(k); tell(alias, id, 'data', { source }); }, 250));
    },
  });

  // ─── Hot reload: watch the source folder of anything on screen ───

  const docWatch = new Map(); // "<project>/<id>" -> { watcher, timer, seenAt }
  const wkey = (alias, id) => store.projectKey(alias) + '/' + id;

  /** Source changed on disk? Version it, restart its data, reload the frames. */
  function syncSource(alias, id) {
    const meta = store.get(alias, id);
    if (!meta) return false;
    const snap = store.snapshot(alias, id);
    if (!snap.ok || !snap.changed) return false;
    store.clearFaults(alias, id);
    // A native widget is linted on every save: its errors are its faults (the widget is not drawn until
    // there are none), so widget_get and the page's error state say them.
    // (With native widgets switched off, a widget.json with a view is refused here, as widget_open refuses it.)
    const m = store.readManifest(alias, id);
    if (m.ok && servesNative(m.manifest)) {
      const lint = lintNative(m.manifest, { hasHtml: store.readHtml(alias, id).ok });
      for (const e of lint.errors.slice(0, 5)) store.addFault(alias, id, { message: problemText(e), where: 'widget.json' });
    } else if (m.ok && refusesNative(m.manifest)) store.addFault(alias, id, { message: NATIVE_OFF_ERROR, where: 'widget.json' });
    store.touchDoc(alias, id);
    sources.refresh(alias, id);
    tell(alias, id, 'doc');
    return true;
  }

  function watchDoc(alias, id) {
    const k = wkey(alias, id);
    const have = docWatch.get(k);
    if (have) { have.seenAt = Date.now(); return; }
    const dir = store.sourceDir(alias, id);
    const entry = { watcher: null, timer: null, seenAt: Date.now() };
    const kick = () => { clearTimeout(entry.timer); entry.timer = setTimeout(() => { try { syncSource(alias, id); } catch { /* next change retries */ } }, 250); };
    try {
      entry.watcher = fsWatch(dir, { persistent: false, recursive: true }, kick);
      entry.watcher.on('error', () => {});
    } catch { /* no folder yet, or no recursive watch here: widget tools sync explicitly */ }
    docWatch.set(k, entry);
  }

  const reaper = setInterval(() => {
    const now = Date.now();
    for (const [k, e] of docWatch) {
      if (now - e.seenAt < 90_000) continue;
      clearTimeout(e.timer);
      try { e.watcher?.close(); } catch { /* gone */ }
      docWatch.delete(k);
    }
  }, 30_000);
  reaper.unref?.();

  // ─── Views ───

  function hasChipFace(alias, id) {
    const h = store.readHtml(alias, id);
    return h.ok && /<[a-z][^>]*\sdata-chip(?=[\s=>\/])/i.test(h.html);
  }

  function publicMeta(alias, meta) {
    const m = store.readManifest(alias, meta.id);
    const g = store.grantState(alias, meta.id, m.ok ? m.manifest : {});
    const native = m.ok && servesNative(m.manifest);
    return {
      id: meta.id, project: meta.project, title: meta.title, icon: meta.icon || '',
      // widgets-native: 'native' (a view Crundi draws) or 'complex' (its own index.html in a frame). Not sent
      // while native widgets are switched off (NATIVE_WIDGETS), as before 6b.
      ...(NATIVE_WIDGETS ? { kind: native ? 'native' : 'complex' } : {}),
      slot: store.effectiveSlot(meta), requestedSlot: meta.slot, chat: meta.chat || '', beside: meta.beside || '',
      state: meta.state, lifecycle: meta.lifecycle, rev: meta.rev || 0, version: meta.version || 0,
      global: meta.project === store.GLOBAL, home: meta.home || '',
      // A top-level element marked data-chip is the widget's live face in the top bar.
      // (A native widget's face is its chip.view; an older client draws the doc's "Update Crundi" face for it.)
      chipLive: native ? !!(m.manifest.chip && Array.isArray(m.manifest.chip.view) && m.manifest.chip.view.length) : hasChipFace(alias, meta.id),
      // The chip's source, path, label and tone: widget_open's was checked when it was stored (cleanChip), and a
      // manifest's is checked here the same way, so no client meets an unchecked tone map or path. A native chip keeps its view.
      size: meta.size || null, chip: meta.chip || (m.ok && chipOf(m.manifest.chip)) || null,
      // The short value beside the title (widget-meta): set by widget_open, else the manifest's.
      meta: meta.meta || (m.ok && store.cleanMetaField(m.manifest.meta)) || null,
      collapsed: !!(meta.user && meta.user.collapsed),
      chatLive: !!(meta.chat && claudeUi && claudeUi.has && claudeUi.has(meta.chat)),
      needsGrant: g.needed && !g.granted, faults: (meta.faults || []).length,
      createdAt: meta.createdAt, updatedAt: meta.updatedAt,
    };
  }

  /**
   * What a project's pages show: its own widgets, then the global ones. A
   * project widget hides a global one with the same id, so an id means one
   * thing on any given page.
   */
  function listFor(alias) {
    const own = store.list(alias).map((m) => publicMeta(alias, m));
    if (store.projectKey(alias) === store.GLOBAL) return own;
    const have = new Set(own.map((w) => w.id));
    return own.concat(store.list(store.GLOBAL).filter((m) => !have.has(m.id)).map((m) => publicMeta(store.GLOBAL, m)));
  }

  /** Move a widget between its project and global, and tell every page. */
  function changeScope(alias, id, toGlobal) {
    const from = store.resolveScope(alias, id);
    if (!from) return { ok: false, error: 'No such widget' };
    const to = toGlobal ? store.GLOBAL : (store.homeAlias(from, id) || store.projectKey(alias));
    sources.drop(from, id);
    const r = store.moveScope(from, id, to);
    if (!r.ok) return r;
    if (!r.unchanged) {
      const e = docWatch.get(wkey(from, id));
      if (e) { clearTimeout(e.timer); try { e.watcher?.close(); } catch { /* gone */ } docWatch.delete(wkey(from, id)); }
      // Both sides: pages on the old scope drop it, pages everywhere pick it up.
      tell(from, id, 'list');
      tell(to, id, 'list');
    }
    return { ok: true, widget: publicMeta(to, r.widget), global: store.projectKey(to) === store.GLOBAL, left: r.left || '', inPlace: r.inPlace || [] };
  }

  // ─── Calls from inside a frame ───

  function runCommand(cmd, cwd) {
    return new Promise((resolve) => {
      let out = '', err = '', done = false;
      const finish = (r) => { if (!done) { done = true; resolve(r); } };
      let child;
      try { child = spawn(cmd, { cwd, shell: true, stdio: ['ignore', 'pipe', 'pipe'] }); }
      catch (e) { return finish({ ok: false, error: e.message }); }
      const killer = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* gone */ } finish({ ok: false, error: 'Timed out after 30s' }); }, 30_000);
      child.stdout.on('data', (d) => { if (out.length < 16_000) out += d; });
      child.stderr.on('data', (d) => { if (err.length < 4_000) err += d; });
      child.on('error', (e) => { clearTimeout(killer); finish({ ok: false, error: e.message }); });
      child.on('close', (code) => { clearTimeout(killer); finish({ ok: code === 0, code, stdout: out.slice(0, 16_000), stderr: err.slice(0, 4_000), ...(code === 0 ? {} : { error: (err || out).trim().slice(0, 300) || `Exit ${code}` }) }); });
    });
  }

  /**
   * A write action (docs/build/redesign-6.md 4.5), after its grant: one bound SQL statement, or a line, a
   * JSON object or one key of a JSON file. Only inside the widget's own folder or its project, whatever
   * the owner granted; 64 KB a write (writeActionPlan checks and bounds it).
   */
  async function runWrite(alias, id, spec, params) {
    const plan = writeActionPlan(spec, params);
    if (!plan.ok) return { ok: false, error: plan.error };
    const where = store.resolveDataPath(alias, plan.path, id);
    if (!where.ok) return { ok: false, error: where.error };
    if (!where.inProject) return { ok: false, error: `${plan.path} is outside the widget's folder and its project; a widget writes only there` };
    if (plan.kind === 'sqlite') {
      if (!existsSync(where.path)) return { ok: false, error: `No such database: ${plan.path}` };
      let db = null;
      try {
        const { DatabaseSync } = await import('node:sqlite');
        db = new DatabaseSync(where.path);
        db.exec('PRAGMA busy_timeout = 3000');
        const r = db.prepare(plan.sql).run(plan.params);
        return { ok: true, changes: Number(r.changes) || 0, lastInsertRowid: Number(r.lastInsertRowid) || 0 };
      } catch (err) {
        return { ok: false, error: err.code === 'ERR_UNKNOWN_BUILTIN_MODULE' ? 'sqlite actions need Node 22.5 or newer on the Crundi server' : 'sqlite: ' + err.message };
      } finally { try { db?.close(); } catch { /* closed */ } }
    }
    // A file. where.path is where it really leads (its nearest existing folder's real path, links followed), judged
    // above; only then is its folder made, under that real folder, and the path judged again once it exists.
    try { mkdirSync(dirname(where.path), { recursive: true }); } catch (err) { return { ok: false, error: `Could not make the folder for ${plan.path}: ${err.message}` }; }
    const again = store.resolveDataPath(alias, plan.path, id);
    if (!again.ok || !again.inProject || again.path !== where.path) return { ok: false, error: `${plan.path} is outside the widget's folder and its project; a widget writes only there` };
    // The target itself is never a link (one made since the check would lead elsewhere): refused here, and opened
    // with O_NOFOLLOW where the system has it.
    let had = null; try { had = lstatSync(again.path); } catch { /* a new file */ }
    if (had && !had.isFile()) return { ok: false, error: `${plan.path} is not a plain file` };
    try {
      if (plan.write === 'set-json') {
        let doc = {};
        if (existsSync(again.path)) {
          if (statSync(again.path).size > 4 * 1024 * 1024) return { ok: false, error: `${plan.path} is over 4 MB` };
          try { doc = JSON.parse(readFileSync(again.path, 'utf8').replace(/^\uFEFF/, '') || '{}'); } catch { return { ok: false, error: `${plan.path} is not JSON, so a key cannot be set in it` }; }
          if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return { ok: false, error: `${plan.path} is not a JSON object` };
        }
        setDotted(doc, plan.key, plan.value);
        const body = JSON.stringify(doc, null, 2) + '\n';
        if (Buffer.byteLength(body) > 4 * 1024 * 1024) return { ok: false, error: `${plan.path} would be over 4 MB` };
        // Atomically: a reader sees the old file or the new one, never half.
        // Written owner-only, then given the file's mode before it takes its place: an existing file keeps its own
        // (a project file is the person's), a new one is an ordinary 0644 file.
        const tmp = again.path + '.' + randomBytes(4).toString('hex') + '.tmp';
        writeFileSync(tmp, body, { mode: 0o600, flag: 'wx' });
        try { chmodSync(tmp, had ? had.mode & 0o7777 : 0o644); } catch { /* Windows: no modes to keep */ }
        renameSync(tmp, again.path);
      } else {
        const fd = openSync(again.path, fsConst.O_WRONLY | fsConst.O_APPEND | fsConst.O_CREAT | (fsConst.O_NOFOLLOW || 0), 0o666);
        try { writeSync(fd, plan.text); } finally { closeSync(fd); }
      }
      return { ok: true };
    } catch (err) { return { ok: false, error: `Could not write ${plan.path}: ${err.message}` }; }
  }

  // A widget opened from no chat (a seed, or one made outside a chat) has no chat to tell; the renderer puts this
  // after the step's own words ("Saved the note, but could not tell the chat: …").
  const noChat = (meta) => (meta.chat ? 'The chat that owns this widget is not known' : 'this widget was not opened from a chat, so there is no chat to tell');

  async function frameCall(alias, id, op, args) {
    const meta = store.get(alias, id);
    if (!meta) return { ok: false, error: 'No such widget' };
    const a = args && typeof args === 'object' ? args : {};
    if (op === 'store.set') {
      const r = store.storeSet(alias, id, a.key, a.value);
      // Every other copy of this widget on screen (its chip, its pane, another
      // browser) hears about it; that is what keeps them one widget.
      if (r.ok) tell(alias, id, 'store');
      return r;
    }
    if (op === 'emit') return store.addEvent(alias, id, a.name, a.payload);
    if (op === 'toast' || op === 'openLink') return { ok: true }; // the page does these itself
    const m = store.readManifest(alias, id);
    if (!m.ok) return m;
    const manifest = m.manifest;
    const g = store.grantState(alias, id, manifest);
    const needGrant = () => (g.granted ? null : { ok: false, error: 'This widget is waiting for approval. Approve it from the widget\'s header first.', needsGrant: true });
    if (op === 'prompt') {
      if (!(Array.isArray(manifest.allow) && manifest.allow.includes('prompt'))) return { ok: false, error: 'This widget does not declare "allow": ["prompt"] in widget.json' };
      const no = needGrant(); if (no) return no;
      if (!meta.chat || !claudeUi) return { ok: false, error: noChat(meta), noChat: !meta.chat };
      // A native prompt may attach what the person captured ({ text, attach: [refs] }): each file's full path on
      // its own line after the text, as the composer adds an attachment, so the chat can open it.
      const paths = [];
      // Only what the widget keeps (its captures and uploads, files/…): a project file or the widget's own folder
      // is not attached, whatever path the data names (UAT 6b F150).
      for (const ref of (NATIVE_WIDGETS && Array.isArray(a.attach) ? a.attach : []).slice(0, 20)) {
        if (!/^files\/[^/\\]+$/.test(String(ref || ''))) return { ok: false, error: `${ref} is not one of this widget's files` };
        const f = store.resolveWidgetFile(alias, id, String(ref || ''));
        if (!f.ok) return { ok: false, error: f.status === 413 ? `${ref}: ${f.error}` : `${ref} is not one of this widget's files` };
        paths.push(f.path);
      }
      const text = String(a.text || '').slice(0, 4000);
      return claudeUi.sendMessage(meta.chat, paths.length ? (text ? text + '\n\n' : '') + paths.join('\n') : text);
    }
    if (op === 'action') {
      const spec = manifest.actions && manifest.actions[a.name];
      if (!spec) return { ok: false, error: `No action "${a.name}" in widget.json` };
      const params = a.params && typeof a.params === 'object' ? a.params : {};
      if (spec.kind === 'event') { store.addEvent(alias, id, a.name, params); return { ok: true }; }
      const no = needGrant(); if (no) return no;
      if (spec.kind === 'command') return runCommand(fillTemplate(spec.run, params, true), store.commandRoot(alias, id) || process.env.HOME || '/');
      if (spec.kind === 'prompt') {
        if (!meta.chat || !claudeUi) return { ok: false, error: noChat(meta), noChat: !meta.chat };
        return claudeUi.sendMessage(meta.chat, fillTemplate(spec.text, params).slice(0, 4000));
      }
      if (spec.kind === 'tool') {
        if (!ACTION_TOOLS.has(spec.tool)) return { ok: false, error: `"${spec.tool}" cannot be wired to a widget. Allowed: ${[...ACTION_TOOLS].join(', ')}` };
        const out = await callTool(spec.tool, { alias: store.homeAlias(alias, id), ...fillArgs(spec.args || {}, params) });
        if (out && out.ok) sources.refresh(alias, id);
        return out;
      }
      if (NATIVE_WIDGETS && (spec.kind === 'sqlite' || spec.kind === 'file')) {
        const out = await runWrite(alias, id, spec, params);
        if (out.ok && spec.kind === 'sqlite') sources.refresh(alias, id);
        return out;
      }
      return { ok: false, error: NATIVE_WIDGETS ? `Unknown action kind "${spec.kind}". Use command, tool, prompt, event, sqlite or file.` : `Unknown action kind "${spec.kind}". Use command, tool, prompt or event.` };
    }
    return { ok: false, error: `Unknown call "${op}"` };
  }

  // ─── HTTP ───

  /** The harness page, fetched by the headless browser with a one-off ticket. */
  function handleHarness(req, res, url) {
    const html = takeHarnessPage(url.searchParams.get('ticket'));
    if (!html) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Expired'); return; }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(html);
  }

  /**
   * @returns {Promise<boolean>} true when the request was a widget route
   */
  async function handleHttp(req, res, url, path, { json, readBody, confined }) {
    if (!path.startsWith('/api/widgets')) return false;
    if (confined) { json(res, { ok: false, error: 'Not available' }, 403); return true; }
    const q = url.searchParams;
    // (Upload and file answer only with native widgets switched on; off, they are the 404 of any unknown
    // route, as before 6b, which a client already reads as "this server does not support it".)
    // A capture or a picked file (widgets-native): { project, id, name, mime, data (base64) }, read with a cap
    // (a 60 MB video is 80 MB of base64), kept in the widget's files/ (store.saveUpload says the limits).
    if (NATIVE_WIDGETS && path === '/api/widgets/upload' && req.method === 'POST') {
      // The largest body is a 60 MB video as base64 (4.7). A body said or found to be larger is answered at once and
      // its connection closed when the answer is out, so the rest is never read; the type's own cap (20 MB a file,
      // 60 MB a video) and the widget's 200 MB are store.saveUpload's, said as the reason.
      const cap = Math.ceil(store.LIMITS.video * 4 / 3) + 64 * 1024;
      const tooBig = () => { res.on('finish', () => req.destroy()); json(res, { ok: false, error: `it is larger than ${store.LIMITS.video / 1048576} MB` }, 413); return true; };
      const said = Number(req.headers && req.headers['content-length']);
      if (Number.isFinite(said) && said > cap) return tooBig();
      let raw = await readCapped(req, cap);
      if (raw === null) return tooBig();
      let b = {};
      try { b = JSON.parse(raw) || {}; } catch { json(res, { ok: false, error: 'the file did not arrive whole' }, 400); return true; }
      raw = null; // (the body's text is not kept beside the parsed copy)
      const uid = String(b.id || '');
      const scope = (uid && store.resolveScope(String(b.project || ''), uid)) || '';
      if (!scope) { json(res, { ok: false, error: 'No such widget' }, 404); return true; }
      const r = store.saveUpload(scope, uid, { name: b.name, mime: b.mime, data: b.data });
      if (!r.ok) { json(res, { ok: false, error: r.error }, r.status || 400); return true; }
      json(res, r); return true;
    }
    let body = {};
    if (req.method === 'POST') { try { body = JSON.parse(await readBody(req)) || {}; } catch { body = {}; } }
    const asked = String((req.method === 'POST' ? body.project : q.get('project')) || '');
    const id = String((req.method === 'POST' ? body.id : q.get('id')) || '');
    // A page names the project it is showing. The widget may be a global one
    // shown there, so the id is looked up in the project first, then globally.
    const alias = (id && store.resolveScope(asked, id)) || asked;

    if (path === '/api/widgets' && req.method === 'GET') { json(res, { ok: true, widgets: listFor(asked), slots: store.SLOTS }); return true; }

    if (path === '/api/widgets/scope' && req.method === 'POST') { json(res, changeScope(asked, id, !!body.global)); return true; }

    if (path === '/api/widgets/doc' && req.method === 'GET') {
      const meta = store.get(alias, id);
      if (!meta) { json(res, { ok: false, error: 'No such widget' }, 404); return true; }
      watchDoc(alias, id);
      // The native branch answers only with native widgets switched on (NATIVE_WIDGETS); off, a widget.json
      // with a view is not served at all.
      { const mf = store.readManifest(alias, id); if (mf.ok && refusesNative(mf.manifest)) { json(res, { ok: false, error: 'not supported' }, 404); return true; } }
      const doc = await buildDoc(alias, id, { chip: q.get('chip') === '1' });
      const g = store.grantState(alias, id, doc.manifest);
      const out = {
        ok: true, html: doc.html, rev: meta.rev || 0, widget: publicMeta(alias, meta), problems: doc.problems,
        grant: { needed: g.needed, granted: g.granted, hash: g.hash, items: g.items },
        actions: Object.keys((doc.manifest && doc.manifest.actions) || {}),
      };
      // widgets-native (D3): a native widget's view for a newer client to draw; `html` stays the page an older
      // client shows in its frame ("This widget needs a newer Crundi"). An invalid one has view null and its
      // problems, and is drawn as the failed state with the first. voice: Crundi's voice is set up, so a speak
      // action uses it (POST /api/voice/speak), else the device's.
      if (doc.native) {
        const n = doc.native;
        Object.assign(out, {
          kind: 'native', view: n.view, chipView: n.chipView, when: n.when || [], state: n.state, storeDefaults: n.storeDefaults,
          density: n.density, voice: crundiVoiceReady(),
          ...(n.view ? {} : { error: n.errors.length ? problemText(n.errors[0]) : 'This widget could not be drawn' }),
        });
      }
      json(res, out);
      return true;
    }

    // A file the widget's data names (D12): its folder ("./x"), its files ("files/x") or its project, nothing
    // else whatever is granted. Images, sounds and videos show in place; anything else, or ?download=1, comes
    // as an attachment. HEAD gives the size (a download row's "48 KB"); one byte range for seeking a recording.
    if (NATIVE_WIDGETS && path === '/api/widgets/file' && (req.method === 'GET' || req.method === 'HEAD')) {
      if (!store.get(alias, id)) { json(res, { ok: false, error: 'Not found' }, 404); return true; }
      const f = store.resolveWidgetFile(alias, id, q.get('path'));
      if (!f.ok) {
        if (f.reason) console.warn(`[widgets] ${store.projectKey(alias)}/${id}: file refused, ${f.reason}`);
        json(res, { ok: false, error: f.error }, f.status || 404); return true;
      }
      const download = q.get('download') === '1';
      const shows = !download && /^(image\/(png|jpeg|gif|webp|avif|bmp|svg\+xml|x-icon)|audio\/[\w.+-]+|video\/[\w.+-]+)$/.test(f.mime);
      const safeName = f.name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
      const headers = {
        'Content-Type': shows || download ? f.mime : 'application/octet-stream',
        'Content-Disposition': `${shows ? 'inline' : 'attachment'}; filename="${safeName}"; filename*=UTF-8''${rfc5987(f.name)}`,
        'Accept-Ranges': 'bytes', 'Cache-Control': 'private, no-cache', 'X-Content-Type-Options': 'nosniff',
        // Whatever the file is, it never runs as this page (an SVG or an HTML file opened on its own).
        'Content-Security-Policy': "default-src 'none'; img-src data:; media-src 'self'; style-src 'unsafe-inline'; sandbox",
      };
      // (An empty file has no byte to range over: it comes whole, 0 bytes, whatever Range asks.)
      const range = f.size ? byteRange(req.headers.range, f.size) : null;
      if (range && range.bad) { res.writeHead(416, { 'Content-Range': `bytes */${f.size}` }); res.end(); return true; }
      if (range) { headers['Content-Range'] = `bytes ${range.start}-${range.end}/${f.size}`; headers['Content-Length'] = range.end - range.start + 1; }
      else headers['Content-Length'] = f.size;
      res.writeHead(range ? 206 : 200, headers);
      if (req.method === 'HEAD' || !f.size) { res.end(); return true; }
      // Exactly the bytes the Content-Length said, even if the file grows or shrinks while it is read.
      createReadStream(f.path, range ? { start: range.start, end: range.end } : { start: 0, end: f.size - 1 }).on('error', () => res.destroy()).pipe(res);
      return true;
    }

    if (path === '/api/widgets/data' && req.method === 'GET') {
      if (!store.get(alias, id)) { json(res, { ok: false, error: 'No such widget' }, 404); return true; }
      if (q.get('storeOnly') === '1') { json(res, { ok: true, data: {}, store: store.storeAll(alias, id) }); return true; }
      watchDoc(alias, id);
      let all = sources.values(alias, id);
      // The first look starts the sources, and a query or a command has not
      // answered yet. Hand back real values rather than a frame of nulls that
      // depends on a follow-up event to fill in.
      for (let i = 0; i < 15 && Object.values(all).some((v) => v.kind !== 'push' && !v.rev); i++) {
        await new Promise((r) => setTimeout(r, 100));
        all = sources.values(alias, id);
      }
      const only = q.get('source');
      json(res, { ok: true, data: only ? (all[only] ? { [only]: all[only] } : {}) : all, store: only ? undefined : store.storeAll(alias, id) });
      return true;
    }

    if (path === '/api/widgets/watch' && req.method === 'POST') {
      for (const wid of (Array.isArray(body.ids) ? body.ids : []).slice(0, 40)) {
        const scope = store.resolveScope(asked, String(wid));
        if (!scope) continue;
        sources.watch(scope, String(wid));
        watchDoc(scope, String(wid));
      }
      json(res, { ok: true }); return true;
    }

    if (path === '/api/widgets/call' && req.method === 'POST') { json(res, await frameCall(alias, id, String(body.op || ''), body.args)); return true; }

    if (path === '/api/widgets/user' && req.method === 'POST') {
      const r = store.setUser(alias, id, body.patch || {});
      if (r.ok) tell(alias, id, 'list');
      json(res, r.ok ? { ok: true, widget: publicMeta(alias, r.widget) } : r); return true;
    }

    if (path === '/api/widgets/grant' && req.method === 'POST') {
      const r = body.revoke ? store.revoke(alias, id) : store.grant(alias, id, String(body.hash || ''));
      if (r.ok) { sources.refresh(alias, id); tell(alias, id, 'doc'); }
      json(res, r); return true;
    }

    if (path === '/api/widgets/fault' && req.method === 'POST') {
      store.addFault(alias, id, { message: body.message, where: body.where });
      json(res, { ok: true }); return true;
    }

    if (path === '/api/widgets/delete' && req.method === 'POST') {
      sources.drop(alias, id);
      const r = store.remove(alias, id, { keepSource: !!body.keepSource });
      if (r.ok) tell(alias, id, 'list');
      json(res, r); return true;
    }

    if (path === '/api/widgets/versions' && req.method === 'GET') { json(res, { ok: true, versions: store.listVersions(alias, id) }); return true; }

    if (path === '/api/widgets/rollback' && req.method === 'POST') {
      const r = store.rollback(alias, id, body.version);
      if (r.ok) { sources.refresh(alias, id); tell(alias, id, 'doc'); }
      json(res, r); return true;
    }

    if (path === '/api/widgets/renders' && req.method === 'GET') {
      const file = join(rendersDir(alias, id), 'index.json');
      let idx = null; try { idx = JSON.parse(readFileSync(file, 'utf8')); } catch { /* none yet */ }
      json(res, { ok: true, renders: idx }); return true;
    }

    if (path === '/api/widgets/render-image' && req.method === 'GET') {
      const name = String(q.get('name') || '');
      if (!/^[a-z-]{1,24}--[a-zA-Z0-9_-]{1,40}$/.test(name) || !store.validId(id)) { json(res, { ok: false, error: 'Bad name' }, 400); return true; }
      const file = join(rendersDir(alias, id), name + '.png');
      if (!existsSync(file)) { json(res, { ok: false, error: 'Not found' }, 404); return true; }
      res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      res.end(readFileSync(file)); return true;
    }

    json(res, { ok: false, error: 'Not found' }, 404);
    return true;
  }

  function rendersDir(alias, id) { return join(store.stateDirOf(alias, id), 'renders'); }

  // ─── MCP tools ───

  let guideCache = null, guideNative = false;
  async function guide() {
    if (!guideCache || guideNative !== NATIVE_WIDGETS) {
      guideNative = NATIVE_WIDGETS;
      try { guideCache = readFileSync(join(__dirname, 'widget-runtime', 'GUIDE.md'), 'utf8').replace(/\r\n/g, '\n'); }
      catch { guideCache = 'The widget guide is missing from this install.'; }
      // GUIDE.md says what differs with native widgets as <!--native:-->on<!--html:-->off<!--/-->: switched off it
      // is the HTML guide of before 6b, with no word of native widgets (UAT 6b F155).
      guideCache = guideCache.replace(/<!--native:-->([\s\S]*?)<!--html:-->([\s\S]*?)<!--\/-->/g, (_, on, off) => (NATIVE_WIDGETS ? on : off));
      // Native widgets after it (4.15), their component list made from the schema so it cannot drift.
      if (NATIVE_WIDGETS) try {
        const native = readFileSync(join(__dirname, 'widget-runtime', 'GUIDE-native.md'), 'utf8').replace(/\r\n/g, '\n');
        guideCache = guideCache.replace(/\s*$/, '\n\n') + native.replace('{{COMPONENTS}}', () => componentsGuide());
      } catch { /* the HTML guide alone still works */ }
    }
    let tokens = '';
    try { tokens = guideTokenLines(await tokenList()); } catch { /* guide still useful */ }
    return guideCache.replace('{{TOKENS}}', tokens).replace('{{FRAMES}}', Object.entries(FRAMES).map(([k, f]) => `- \`${k}\` ${f.width}×${f.height} — ${f.label}`).join('\n'));
  }

  function statusFor(alias, id) {
    const meta = store.get(alias, id);
    if (!meta) return { ok: false, error: `No widget "${id}"` };
    const m = store.readManifest(alias, id);
    const g = store.grantState(alias, id, m.ok ? m.manifest : {});
    const vals = sources.values(alias, id);
    const src = {};
    for (const [name, v] of Object.entries(vals)) {
      let size = 0; try { size = JSON.stringify(v.value).length; } catch { /* unsized */ }
      src[name] = { kind: v.kind, rev: v.rev, ...(v.error ? { error: v.error } : { bytes: size }), ...(v.at ? { updated: new Date(v.at).toISOString() } : {}) };
    }
    const user = meta.user || {};
    const out = {
      ok: true, id, title: meta.title, state: meta.state, lifecycle: meta.lifecycle,
      scope: meta.project === store.GLOBAL ? 'global' : 'project', ...(meta.home ? { homeProject: meta.home } : {}),
      slot: store.effectiveSlot(meta), requestedSlot: meta.slot, version: meta.version || 0,
      sourceDir: store.sourceDir(alias, id), sources: src, fixtures: store.listFixtures(alias, id),
      faults: (meta.faults || []).map((f) => ({ message: f.message, where: f.where || undefined, at: new Date(f.at).toISOString() })),
    };
    if (!m.ok) out.manifestError = m.error;
    if (!NATIVE_WIDGETS) { /* as before 6b: no kind, no lint */ } else if (m.ok && servesNative(m.manifest)) {
      out.kind = 'native';
      const lint = lintNative(m.manifest, { hasHtml: store.readHtml(alias, id).ok });
      if (lint.errors.length || lint.warnings.length) out.lint = { errors: lint.errors.map(problemText), warnings: lint.warnings.map(problemText) };
    } else out.kind = 'complex';
    if (g.needed) out.approval = g.granted ? 'granted' : { status: 'waiting for the owner', items: g.items };
    const notes = [];
    if (user.closed) notes.push('The person closed this widget. Do not reopen it unless they ask.');
    if (user.slot && user.slot !== meta.slot) notes.push(`The person moved it from "${meta.slot}" to "${user.slot}". Leave it there.`);
    if (user.collapsed) notes.push('The person collapsed it.');
    if (notes.length) out.person = notes;
    return out;
  }

  /**
   * @returns {Promise<object|null>} a tool result, or null when not a widget tool
   */
  async function handleMcp(tool, a = {}) {
    // What a chat on a worker PC brought with the call (its own folder of the
    // widget, laid over the source first): said in the answer, whichever tool it was.
    const pc = { from: null, came: false };
    const r = await handleTool(tool, a, pc);
    if (r && r.ok !== false && pc.from) {
      if (pc.came) r.fromPc = pc.from.files;
      // (Not a file this very call gave anew: the PC's copy went and the call's is there in its place.)
      const anew = tool !== 'widget_open' ? [] : [a.html !== undefined ? 'index.html' : '', a.manifest ? 'widget.json' : '', ...Object.keys(a.fixtures && typeof a.fixtures === 'object' ? a.fixtures : {}).map((k) => `fixtures/${k}.json`)];
      const gone = pc.from.removed.filter((f) => !anew.includes(f));
      if (gone.length) r.removedWithPc = gone;
    }
    return r;
  }

  async function handleTool(tool, a, pc) {
    if (!tool.startsWith('widget_')) return null;
    const project = String(a.alias || '');
    const id = String(a.id || '').toLowerCase();
    // An id is this project's widget if there is one, else a global one.
    // A new id is created in the project.
    const alias = (id && store.resolveScope(project, id)) || project;

    if (tool === 'widget_guide') return { ok: true, content: [{ type: 'text', text: await guide() }] };

    // A chat on a worker PC edits the widget's folder on ITS disk: the server
    // fetched it for this call (workers-chats.js, never from the chat's own
    // arguments), and it is laid over the source here before anything reads it.
    // (pcSource: where it was unpacked; pcGone: the PC has no such folder, which is
    // the same as an empty one; pcBy: which chat, so only what IT brought before and
    // no longer has is removed.)
    if ((a.pcSource || a.pcGone) && store.validId(id) && (tool === 'widget_open' || store.get(alias, id))) {
      const fromPc = store.mergeSourceFrom(alias, id, a.pcSource ? String(a.pcSource) : null, { by: typeof a.pcBy === 'string' ? a.pcBy : '' });
      if (!fromPc.ok) return fromPc;
      pc.from = fromPc; pc.came = !!a.pcSource;
    }

    if (tool === 'widget_list') {
      // kind (widgets-native): 'native' or 'complex', so Claude sees which is which; none while switched off, as before 6b.
      return { ok: true, widgets: listFor(project).map((w) => ({ id: w.id, title: w.title, ...(w.kind ? { kind: w.kind } : {}), slot: w.slot, state: w.state, lifecycle: w.lifecycle, global: w.global || undefined, needsApproval: w.needsGrant || undefined, faults: w.faults || undefined })) };
    }

    if (tool === 'widget_open') {
      if (!store.validId(id)) return { ok: false, error: 'Give the widget an id: lowercase letters, digits and dashes, e.g. "task-progress"' };
      const existing = store.get(alias, id);
      const prevClosed = existing && existing.user && existing.user.closed;
      let manifest = a.manifest;
      if (typeof manifest === 'string') { try { manifest = JSON.parse(manifest); } catch (e) { return { ok: false, error: 'manifest is not valid JSON: ' + e.message }; } }
      // Native widgets switched off (NATIVE_WIDGETS): a manifest with a view is refused, given here or on disk.
      if (refusesNative(manifest) || (!manifest && refusesNative(store.readManifest(alias, id).manifest))) return { ok: false, error: NATIVE_OFF_ERROR };
      if (a.html !== undefined || manifest || a.fixtures) {
        const w = store.writeSource(alias, id, { html: a.html, manifest, fixtures: a.fixtures });
        if (!w.ok) return w;
      }
      const mf = store.readManifest(alias, id);
      const fromManifest = mf.ok ? mf.manifest : {};
      const r = store.upsert(alias, id, {
        title: a.title !== undefined ? a.title : (existing ? undefined : fromManifest.title),
        icon: a.icon !== undefined ? a.icon : fromManifest.icon,
        slot: a.slot !== undefined ? a.slot : (existing ? undefined : (fromManifest.slot || 'cell')),
        chat: a.sessionId || (existing ? undefined : ''),
        beside: a.beside, lifecycle: a.lifecycle !== undefined ? a.lifecycle : (existing ? undefined : fromManifest.lifecycle),
        size: a.size || fromManifest.size, chip: a.chip !== undefined ? a.chip : undefined,
        meta: a.meta !== undefined ? a.meta : undefined,
      });
      if (!r.ok) return r;
      if (a.data && typeof a.data === 'object') {
        for (const [name, value] of Object.entries(a.data)) {
          const p = store.push(alias, id, name, { value });
          if (!p.ok) return p;
        }
      }
      const changed = syncSource(alias, id);
      if (!changed) sources.refresh(alias, id);
      tell(alias, id, 'list');
      if (a.data) tell(alias, id, 'data', {});
      const st = statusFor(alias, id);
      const doc = await buildDoc(alias, id);
      const next = [];
      const nativeNow = mf.ok && servesNative(mf.manifest);
      if (nativeNow) {
        next.push(st.lint && st.lint.errors.length
          ? 'Fix the lint errors in problems (widget.json): a native widget is not drawn until there are none.'
          : `Edit ${join(store.sourceDir(alias, id), 'widget.json')} (its view); the widget reloads on save. Call widget_render to see it before you say it is done.`);
      } else if (!store.readHtml(alias, id).ok) next.push(`Write ${join(store.sourceDir(alias, id), 'index.html')} (a body fragment: markup, <style>, <script>). It hot-reloads on save.`);
      else next.push('Edit the files in sourceDir; the widget reloads on save. Call widget_render to see it before you say it is done.');
      if (st.approval && st.approval !== 'granted') next.push('It asks for things the owner must approve; they see the request on the widget. Sources that need it stay empty until then.');
      if (prevClosed) next.push('The person had closed this widget; it is open again because you asked.');
      return { ...st, created: r.created, problems: doc.problems.length ? doc.problems : undefined, next };
    }

    if (!store.validId(id)) return { ok: false, error: 'Missing widget id' };
    if (!store.get(alias, id)) return { ok: false, error: `No widget "${id}" in this project. widget_list shows what exists.` };

    if (tool === 'widget_set_data') {
      const source = String(a.source || 'data');
      const change = {};
      if (Object.prototype.hasOwnProperty.call(a, 'value')) change.value = a.value;
      if (a.merge !== undefined) change.merge = a.merge;
      if (a.append !== undefined) { change.append = a.append; change.max = a.max; }
      // store: { key: value } sets the widget's own store (what its inputs show and save; null removes a key).
      let stored = null;
      if (NATIVE_WIDGETS && a.store !== undefined) {
        if (!a.store || typeof a.store !== 'object' || Array.isArray(a.store)) return { ok: false, error: 'store is an object of { key: value } (null removes a key)' };
        // All the keys at once, then one look for captures no key names any more (one moved between keys stays).
        const w = store.storeSetMany(alias, id, Object.entries(a.store).slice(0, 100));
        if (!w.ok) return w;
        stored = w.keys;
        // Every copy on screen redraws what reads those keys.
        if (stored.length) tell(alias, id, 'store');
        if (!Object.keys(change).length) return { ok: true, storeSet: stored };
      }
      if (!Object.keys(change).length) return { ok: false, error: NATIVE_WIDGETS ? 'Give one of: value (replace), merge (deep-merge an object; null deletes a key), append (add to an array), store ({ key: value } for the widget\'s own store)' : 'Give one of: value (replace), merge (deep-merge an object; null deletes a key), append (add to an array)' };
      const r = store.push(alias, id, source, change);
      if (r.ok) tell(alias, id, 'data', { source });
      return stored && r.ok ? { ...r, storeSet: stored } : r;
    }

    if (tool === 'widget_get') {
      syncSource(alias, id);
      const st = statusFor(alias, id);
      const events = store.drainEvents(alias, id);
      if (events.length) st.events = events.map((e) => ({ name: e.name, payload: e.payload, at: new Date(e.at).toISOString() }));
      // What the person entered and captured: the store (every key; an input's value), and the files kept
      // with the widget, each with its full path on this server.
      // (Both from 6b: not while native widgets are switched off.)
      const files = NATIVE_WIDGETS ? store.listFiles(alias, id) : [];
      if (NATIVE_WIDGETS) st.store = store.storeAll(alias, id);
      if (files.length) st.files = files.map((f) => ({ ref: f.ref, name: f.name, size: f.size, mime: f.mime, at: new Date(f.at).toISOString(), path: f.path }));
      const skipped = NATIVE_WIDGETS ? events.filter((e) => e.name === '$sound-skipped').length : 0;
      if (skipped) st.soundsSkipped = `${skipped} sound(s) or speech did not play: the browser had not been pressed yet, or blocked it (see the $sound-skipped events).`;
      st.versions = store.listVersions(alias, id).slice(0, 6).map((v) => ({ version: v.version, at: new Date(v.at).toISOString() }));
      return st;
    }

    if (tool === 'widget_close') {
      if (a.remove) {
        sources.drop(alias, id);
        const r = store.remove(alias, id, { keepSource: !!a.keepSource });
        if (r.ok) tell(alias, id, 'list');
        return r;
      }
      const r = store.setState(alias, id, 'closed');
      if (r.ok) { sources.drop(alias, id); tell(alias, id, 'list'); }
      return r.ok ? { ok: true, closed: id, note: 'Closed, not deleted: widget_open brings it back. Pass remove:true to delete it and its files.' } : r;
    }

    if (tool === 'widget_scope') {
      const r = changeScope(project, id, a.global !== false);
      if (!r.ok) return r;
      const out = { ok: true, id, scope: r.global ? 'global' : 'project', sourceDir: store.sourceDir(r.global ? store.GLOBAL : r.widget.project, id) };
      if (r.global) {
        if (r.left) out.leftInProject = r.left;
        if (r.inPlace.length) out.stillReadFromProject = r.inPlace;
        out.note = [
          'Now global: it shows in every project and is pinned; slot "chip" keeps it in the top bar everywhere.',
          'Its own folder was COPIED to sourceDir, with any data it keeps there, and it is built and fed from that copy from now on. That copy is in Crundi\'s backup.',
          r.left ? 'The folder it came from (leftInProject) was left in place but is no longer read: edit files in sourceDir, and repoint anything that writes the widget\'s data (a script, a schedule, a background process) to sourceDir, or the widget will quietly show old values. Tell the person this.' : '',
          r.inPlace.length ? 'Project data is not copied. The sources in stillReadFromProject still read those files where they are, in the project: they are not in the backup, and the widget loses them if the project is moved or removed. To make it self-contained, keep its data in its own folder and use a "./" path.' : '',
          'Its commands still run in the project it came from.',
        ].filter(Boolean).join(' ');
      } else {
        out.note = 'Back in its project only. Its global folder was copied over the project\'s .crundi/widgets/' + id + ' folder, so that folder is current again and is what it reads.';
      }
      return out;
    }

    if (tool === 'widget_rollback') {
      const r = store.rollback(alias, id, a.version);
      if (r.ok) { sources.refresh(alias, id); tell(alias, id, 'doc'); }
      return r;
    }

    if (tool === 'widget_render') {
      syncSource(alias, id);
      if (!renderSupported()) return { ok: false, error: 'No headless browser on this server, so a widget cannot be rendered for checking.' };
      const live = sources.values(alias, id);
      // Give slow sources (a command, a query) a moment on their first run.
      if (Object.values(live).some((v) => v.kind !== 'push' && !v.rev)) await new Promise((r) => setTimeout(r, 900));
      let states = a.states;
      if (states === 'all' || a.allStates) states = ['live', ...store.listFixtures(alias, id)];
      const r = await renderWidget({ baseUrl: baseUrl(), alias, id, frames: a.frames, states, liveData: sources.values(alias, id) });
      if (!r.ok) return r;
      const d = describeRender(r);
      tell(alias, id, 'render');
      const content = [{ type: 'text', text: d.text }];
      for (const s of r.shots) {
        content.push({ type: 'text', text: `${s.frame}${s.state !== 'live' ? ' · ' + s.state : ''}:` });
        content.push({ type: 'image', data: s.png, mimeType: 'image/png' });
      }
      return { ok: true, content };
    }

    return { ok: false, error: `Unknown widget tool: ${tool}` };
  }

  function stop() { clearInterval(reaper); sources.stopAll(); for (const e of docWatch.values()) { try { e.watcher?.close(); } catch { /* gone */ } } docWatch.clear(); }

  return { handleHttp, handleHarness, handleMcp, stop, sources };
}
