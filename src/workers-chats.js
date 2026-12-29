/**
 * workers-chats.js — whole chats on a worker PC (phase 4, specs/workers-protocol.md).
 *
 * claude-ui.js starts a chat through launch() here when it is created with
 * where: 'worker:<id>'. The PC runs its own claude (the owner's own sign-in
 * there) in its own copy of the project; this file turns that process into a
 * ChildProcess-like object (stdin, stdout, stderr, pid, kill, 'exit') carried
 * over the link, so the stream-json handling above it is the same as for a
 * chat here. It also:
 *   - keeps stdin while the PC is away and hands it over when it is back, and
 *     picks stdout up from the byte it stopped at (chat.attach);
 *   - runs the chat's Crundi tools: the worker program is the chat's MCP
 *     server and relays tools/list and tools/call here (mcp.list, mcp.call);
 *     they run exactly as /api/mcp/call runs them for that chat, as that chat;
 *   - brings the PC's work back (chat.pull) into a worktree of the server's
 *     project on a branch of its own, at each turn end and on demand; a
 *     factory run's chat is pulled by the run instead (pullChat).
 *
 * Created by workers.js, which owns the link and hands every chat.* and mcp.*
 * message here.
 */
import { mkdirSync, writeFileSync, readFileSync, renameSync, existsSync, unlinkSync, rmSync, openSync, writeSync, readSync, closeSync, readdirSync, statSync, realpathSync } from 'node:fs';
import { join, relative, resolve as resolvePath, sep, dirname, basename, isAbsolute } from 'node:path';
import { tmpdir } from 'node:os';
import { randomBytes } from 'node:crypto';
import { execFile } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { PassThrough, Writable } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';
import http from 'node:http';
import https from 'node:https';
import { git, httpsRemote, copyProgressText, sizePair } from './workers-jobs.js';
import { listedTools, prepareToolArgs, PATH_TOOLS, pathArgsOf } from './mcp-tools.js';
import { LIMITS as SKILL_LIMITS } from './skills-store.js';
import { MAX_MEDIA_BYTES } from './inbox-store.js';
import { MAX_PHOTO_BYTES } from './image-input.js';
import { chatToken } from './chat-token.js';

const LOST_AFTER_MS = 30 * 60 * 1000;
const PULL_TIMEOUT_MS = 10 * 60 * 1000;
/** A pull whose PC dropped waits this long for it to come back, then asks again. */
const PULL_GRACE_MS = 2 * 60 * 1000;
/** At most this many tries of one pull (each try is cut short only by a drop). */
const PULL_TRIES = 4;
// How many records of chats with NO folder left on a PC are kept (the
// newest). A chat whose folder is still on its PC keeps its record however
// old it is: see holdsFolder.
const KEEP_CHATS = 200;
const QUEUE_MAX = 16 * 1024 * 1024;

export const CLAUDE_MISSING = (pc) => `Install Claude Code on ${pc}: curl -fsSL https://claude.ai/install.sh | bash (Windows: irm https://claude.ai/install.ps1 | iex), then run claude once to sign in`;

const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');

// ── Files a chat on a PC names in a tool call (mcp-tools.js PATH_TOOLS) ──

const mbText = (n) => `${(n / 1048576).toFixed(n < 10 * 1048576 ? 1 : 0)} MB`;

// chat-media.js is where the copies are kept and where the show_* limits and
// their wording live. It reads the server's configuration when it is loaded,
// so it is loaded at the first call that needs it, not with this module:
// loading this module must not decide where the server keeps its data.
let mediaModule = null;
async function chatMediaModule() {
  if (!mediaModule) mediaModule = await import('./chat-media.js');
  return mediaModule;
}

// widget-store.js likewise (it knows whether a widget is a project's or global).
let widgetStore = null;
async function widgetStoreModule() {
  if (!widgetStore) widgetStore = await import('./widget-store.js');
  return widgetStore;
}

/**
 * The limit behind each PATH_TOOLS `limit`, from the tool's own module, and
 * what the tool itself says of a file over it. The PC is told the number and
 * checks it before it sends a byte; the sentence is put together here.
 * `folderBytes`: for a folder (skill_install), the sum of its files.
 */
let pcLimitsMemo = null;
export async function pcLimits() {
  if (pcLimitsMemo) return pcLimitsMemo;
  const { LIMITS: MEDIA_LIMITS, tooLargeText } = await chatMediaModule();
  pcLimitsMemo = Object.freeze({
    image: { bytes: MEDIA_LIMITS.image, say: (name, size) => tooLargeText('image', name, size) },
    video: { bytes: MEDIA_LIMITS.video, say: (name, size) => tooLargeText('video', name, size) },
    audio: { bytes: MEDIA_LIMITS.audio, say: (name, size) => tooLargeText('audio', name, size) },
    file: { bytes: MEDIA_LIMITS.file, say: (name, size) => tooLargeText('file', name, size) },
    // image-input.js decodeImage's words.
    photo: { bytes: MAX_PHOTO_BYTES, say: (name, size) => `That image is ${(size / 1048576).toFixed(1)} MB; Telegram's limit for photos is 10 MB.` },
    // send_file_to_user: a larger file is not kept in the inbox anyway (inbox-store.js).
    inbox: { bytes: MAX_MEDIA_BYTES, say: (name, size) => `${name} is ${mbText(size)}; a file sent from a PC can be at most ${mbText(MAX_MEDIA_BYTES)} (what the inbox keeps).` },
    // media_add_path has no limit of its own: the same sanity bound as a file offered in a chat.
    media: { bytes: MEDIA_LIMITS.file, say: (name, size) => `${name} is ${mbText(size)}; a file added from a PC can be at most ${mbText(MEDIA_LIMITS.file)}.` },
    // skills-store.js installFromPath's words.
    skill: { bytes: SKILL_LIMITS.upload, folderBytes: SKILL_LIMITS.unpacked, say: (name, size, folder) => (folder ? 'That folder is too large to install as a skill' : 'That file is too large (the limit is 50 MB)') },
  });
  return pcLimitsMemo;
}

// ── "Bring changes back": what would come, and what stays (specs/workers-protocol.md) ──

/** The cap a worker lists when it can preview a pull, leave files behind, say how much is coming, and be stopped. */
export const CAP_PULL_PREVIEW = 'pull-preview';
/** A file this large is marked in the preview (it is still ticked: the person decides). */
export const PULL_LARGE_BYTES = 10 * 1024 * 1024;
// How long the PC may take to say what a pull would bring (it may hash a large copy).
const PULL_PREVIEW_MS = 2 * 60 * 1000;
// How often a running pull says how far it is.
const PULL_PROGRESS_MS = 250;

/** Does `entry` (a file, or a folder with a trailing "/") cover `path`? As worker/src/bring.rs covers(). */
function pathCovers(entry, path) {
  if (!entry) return false;
  if (entry.endsWith('/')) return path === entry.slice(0, -1) || path === entry || path.startsWith(entry);
  return path === entry;
}

/** A list of paths from a client or a file: relative, "/" between parts, no "..", at most 5000. */
export function pullPaths(list) {
  const out = [];
  for (const x of Array.isArray(list) ? list : []) {
    if (typeof x !== 'string') continue;
    const p = x.replace(/\\/g, '/').trim().replace(/^\.\//, '').replace(/^\/+/, '');
    if (!p || p.length > 1024 || p.split('/').includes('..') || out.includes(p)) continue;
    out.push(p);
    if (out.length >= 5000) break;
  }
  return out;
}

/**
 * Does a pull with this choice leave a preview row on the PC? A cache row
 * stays unless it was asked for (`take`); any other stays when it, or a
 * folder above it, was unticked (`leave`).
 */
export function pullLeaves(choice, row) {
  const path = String((row && row.path) || '');
  const leave = (choice && choice.leave) || [], take = (choice && choice.take) || [];
  if (row && row.cache) return !take.some(t => pathCovers(t, path));
  return leave.some(e => pathCovers(e, path));
}

const sizeText = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(n < 10 * 1048576 ? 1 : 0)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`);
const filesText = (n) => `${n.toLocaleString('en-US')} file${n === 1 ? '' : 's'}`;

/** The cap a worker lists when it can send the files a tool call names (specs/workers-protocol.md). */
export const CAP_MCP_FILES = 'mcp-files';
// More paths than any of these tools takes in one call.
const MAX_PC_PATHS = 16;
// No piece of a file for this long: the PC is not sending it any more.
const PC_FILE_IDLE_MS = 10 * 60 * 1000;
// A copy send_file_to_user's half-hour link points at goes a little after the link does.
const PC_LINK_KEEP_MS = 40 * 60 * 1000;
// A folder comes as a tar, and a tar is larger than its files (a header and
// padding per file, more for a long name). The files are what the limit is
// on (the PC checks their sum, and so does the server once unpacked); the
// tar may be this much larger. The worker sends at most 5000 files.
const PC_TAR_SLACK = 16 * 1024 * 1024;
// A file this large takes a while on a home link: the chat says it is coming.
const PC_FILE_PROGRESS_MIN = 20 * 1024 * 1024;
const PC_FILE_PROGRESS_MS = 1000;

// ── Files a tool's ANSWER names, given to the PC (the other way round) ──

/** The cap a worker lists when it takes a file the server gives a chat there (specs/workers-protocol.md). */
export const CAP_MCP_GIVE = 'mcp-give';
/** The cap a worker lists when it sends the folder of the widget a widget_* call names. */
export const CAP_WIDGET_FILES = 'widget-files';
/**
 * The most that is sent to a PC in one file, checked on the server before a
 * byte leaves: a media item (what a file offered in a chat may be at most,
 * chat-media.js LIMITS.file) and the artifacts of a job (what a worker
 * packs at most, worker/src/jobfiles.rs ARTIFACT_LIMIT).
 */
export const PC_GIVE_LIMITS = Object.freeze({ media: 2 * 1024 * 1024 * 1024, artifacts: 2 * 1024 * 1024 * 1024 });
// One piece of a file on its way to a PC, and how much may wait in the
// link's buffer before the next is read.
const GIVE_PIECE = 256 * 1024;
const GIVE_BUFFER_MAX = 8 * 1024 * 1024;
// ...and how far ahead of what the PC has said it wrote (`mcp.got`) the
// server sends: the PC's disk sets the pace, not only the link, so a slow
// disk on a fast link never has more than this of a file waiting in memory.
const GIVE_WINDOW = 4 * 1024 * 1024;
// A widget's folder brought from a PC: more than widget-store.js takes is refused there.
const WIDGET_FOLDER_BYTES = 20 * 1024 * 1024;
/** The widget tools that read the widget's files: the PC's folder is brought up for these. */
const WIDGET_READS = new Set(['widget_open', 'widget_get', 'widget_render', 'widget_scope']);
const WIDGET_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** A file's own name from what a PC called it: never a path, never empty. */
function pcFileName(name) {
  const n = basename(String(name || '').replace(/\\/g, '/')).replace(/[\0-\x1f]/g, '').slice(0, 200);
  return !n || n === '.' || n === '..' ? 'file' : n;
}

/** A PC's name as a branch segment: "Big PC" -> "big-pc". */
export function slug(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'pc';
}

/** The branch a chat's work comes back on: pc/<worker-name-slug>/<chat-short>. */
export function pullBranch(workerName, chatId) {
  return `pc/${slug(workerName)}/${String(chatId).slice(0, 8)}`;
}

function run(cmd, args, cwd, env = null) {
  return new Promise((resolve) => {
    execFile(cmd, args, { cwd, maxBuffer: 16 * 1024 * 1024, timeout: 300_000, windowsHide: true, ...(env ? { env: { ...process.env, ...env } } : {}) }, (err, stdout, stderr) => {
      resolve({ ok: !err, out: String(stdout || ''), err: String(stderr || (err && err.message) || '') });
    });
  });
}

/**
 * A PC's tar is checked before anything is unpacked on this server: every
 * member must be a plain relative path with no ".." part, and a link may
 * only point inside (relative, no ".."), so a PC cannot write outside the
 * folder it is unpacked into. Returns '' when it is safe, else why not.
 */
export async function unsafeTar(file) {
  const l = await run('tar', ['-tvf', file], tmpdir());
  if (!l.ok) return `the PC's files are not a readable tar (${(l.err || '').slice(0, 200)})`;
  const names = await run('tar', ['-tf', file], tmpdir());
  if (!names.ok) return 'the PC\'s files are not a readable tar';
  const bad = (p) => !p || p.startsWith('/') || /^[A-Za-z]:/.test(p) || p.split(/[\\/]/).includes('..');
  for (const n of String(names.out || '').split(/\r?\n/).filter(Boolean)) if (bad(n)) return `a path that leaves the folder (${n.slice(0, 120)})`;
  for (const line of String(l.out || '').split(/\r?\n/)) {
    const t = line.charAt(0);
    if (t !== 'l' && t !== 'h') continue;
    const target = (line.split(t === 'l' ? ' -> ' : ' link to ')[1] || '').trim();
    if (bad(target)) return `a link that points outside the folder (${target.slice(0, 120)})`;
  }
  return '';
}

/** POST JSON and read the JSON answer (the loopback /api/mcp/call). */
function postJson(url, body, headers) {
  return new Promise((resolve) => {
    let u;
    try { u = new URL(url); } catch { resolve({ ok: false, error: 'No API address for tool calls.' }); return; }
    const data = JSON.stringify(body);
    const lib = u.protocol === 'https:' ? https : http;
    const req = lib.request(u, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data), ...headers } }, (res) => {
      const parts = [];
      res.on('data', (c) => parts.push(c));
      res.on('end', () => {
        try { resolve(JSON.parse(Buffer.concat(parts).toString('utf8'))); }
        catch { resolve({ ok: false, error: 'Invalid response' }); }
      });
    });
    req.on('error', (err) => resolve({ ok: false, error: `Could not reach Crundi: ${err.message}` }));
    req.end(data);
  });
}

export function createChats({
  dataDir, now = () => Date.now(), sendTo, bufferedOf = () => 0,
  worker,                       // (id) -> { id, name, online, caps:[], allowChats, info } | null
  api = () => ({ url: '', key: '' }),   // this server's own loopback API and its internal key
  serveSource = null,           // workers-jobs.js's serveSource: a chat's folder is prepared like a job's
  changed = () => {}, log = () => {},
  pullGraceMs = PULL_GRACE_MS, pullTries = PULL_TRIES,   // tests shorten these
  pcFileIdleMs = PC_FILE_IDLE_MS, pcLinkKeepMs = PC_LINK_KEEP_MS,
  pcFileProgressMin = PC_FILE_PROGRESS_MIN, pcFileProgressMs = PC_FILE_PROGRESS_MS,
  pcLimitOverrides = null,      // tests: { skill: { folderBytes } } read at each call
  pcGiveOverrides = null,       // tests: { media, artifacts } (bytes) read at each call
  onPull = () => {},            // (chatId, status): a "bring back" started, moved on or ended
  pullPreviewMs = PULL_PREVIEW_MS, pullProgressMs = PULL_PROGRESS_MS, pullQuietMs = PULL_TIMEOUT_MS,
  titleOf = () => '',           // (chatId) -> the chat's title as its screen shows it now, '' when it has none open
}) {
  const DIR = join(dataDir, 'workers');
  const FILE = join(DIR, 'chats.json');
  const WORKTREES = join(DIR, 'worktrees');
  // The pieces of a pull while it arrives (a bundle, a patch, a tar), and the
  // patch while it is applied: in this server's OWN folder, each named for its
  // chat ("<chat>-<req>.bundle"). A clean stop removes them; a server that is
  // killed mid-pull leaves them, so what is here when the server starts is
  // old by definition and goes, and a chat's older pieces go when its next
  // pull starts. Never the shared temp folder: another Crundi on this machine
  // (a dev one beside the live one) keeps its own there, and nothing of
  // theirs can be told from ours by name.
  const PULL_TMP = join(DIR, 'pull-tmp');
  const pullTmp = (chat, name) => join(PULL_TMP, `${String(chat).replace(/[^A-Za-z0-9_-]/g, '_')}-${name}`);
  /** Remove the pull pieces of `chat` (all chats when null), except the files in `keep`. Returns how many went. */
  function sweepPullTmp(chat = null, keep = []) {
    let n = 0;
    const mine = chat == null ? null : `${String(chat).replace(/[^A-Za-z0-9_-]/g, '_')}-`;
    let names = [];
    try { names = readdirSync(PULL_TMP); } catch { return 0; }
    for (const f of names) {
      if (mine && !f.startsWith(mine)) continue;
      const abs = join(PULL_TMP, f);
      if (keep.includes(abs)) continue;
      try { rmSync(abs, { force: true, recursive: true }); n++; } catch { /* in use, or gone */ }
    }
    return n;
  }
  try { mkdirSync(PULL_TMP, { recursive: true }); } catch { /* reported on use */ }
  { const n = sweepPullTmp(); if (n) log(`[workers] removed ${n} piece${n === 1 ? '' : 's'} of a pull the server did not live to finish`); }
  try { mkdirSync(DIR, { recursive: true }); } catch { /* reported on use */ }

  /** chat id -> record. Live parts (proc, queue, timers) are not saved. */
  const chats = new Map();
  try {
    for (const c of JSON.parse(readFileSync(FILE, 'utf8')).chats || []) {
      if (c && c.chat) chats.set(c.chat, { ...c, state: 'ended', offline: false });
    }
  } catch { /* first run */ }
  const live = new Map();       // chat id -> { proc, queue, queued, lostTimer, pulls }
  const pulls = new Map();      // req -> pending pull

  /**
   * Is this chat's folder, as far as the server knows, still on its PC? Then
   * its record is never dropped, however many newer chats there are: the
   * record is what lets a cleanup of that PC say whose folder it is and that
   * its work was brought back. Without it the folder is one "the server has
   * no record of", which goes only when confirmed by name, and the oldest
   * folders are what a cleanup is mostly for.
   *
   * No folder to answer for: one a cleanup removed or a full report of the
   * PC did not list (folderRemovedAt; noFolderAt for a chat that never got as
   * far as running there), and one whose PC has been removed from this
   * server (nothing can be asked of that PC again, and a PC that joins anew
   * is a new PC with a new id, so such a record can never be matched to a
   * folder: it is kept like any other old record, the newest KEEP_CHATS).
   */
  function holdsFolder(c) {
    if (c.folderRemovedAt || c.noFolderAt || c.source === 'none') return false;
    return !!worker(c.workerId);
  }
  /** Drop the records past the bound: the oldest of those with no folder left, never a live chat's. */
  function prune() {
    const loose = [...chats.values()].filter(c => !live.has(c.chat) && !holdsFolder(c));
    for (const c of loose.slice(0, Math.max(0, loose.length - KEEP_CHATS))) chats.delete(c.chat);
  }
  let saveTimer = null;
  function save() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      try {
        prune();
        const out = [...chats.values()].map(c => ({ ...c, offline: undefined }));
        writeFileSync(`${FILE}.tmp`, JSON.stringify({ chats: out }, null, 1), { mode: 0o600 });
        renameSync(`${FILE}.tmp`, FILE);
      } catch (err) { log(`[workers] chats save failed: ${err.message}`); }
    }, 500);
    saveTimer.unref?.();
  }
  const iso = () => new Date(now()).toISOString();

  // ── Where the code comes from ──

  /** The chat's source, as for a job: git (https remote) when it can, else a copy. */
  async function sourceOf(cwd) {
    const top = (await git(['rev-parse', '--show-toplevel'], cwd)).out.trim();
    if (!top) return { source: 'copy', git: null, base: '', repoRoot: '', relCwd: '' };
    // Both by their real names: on Windows git gives the long form of a path
    // that may be named by its short one (C:\Users\RUNNER~1), and a plain
    // relative() between the two climbs out of the repo.
    const real = (p) => { try { return realpathSync.native(resolvePath(p)); } catch { return resolvePath(p); } };
    let relCwd = relative(real(top), real(cwd)).split(sep).join('/');
    if (relCwd === '..' || relCwd.startsWith('../') || isAbsolute(relCwd)) relCwd = '';
    const commit = (await git(['rev-parse', 'HEAD^{commit}'], cwd)).out.trim();
    const branch = (await git(['rev-parse', '--abbrev-ref', 'HEAD'], cwd)).out.trim();
    // The URL as configured (get-url would apply this server's own insteadOf rewrites).
    const url = httpsRemote((await git(['config', '--get', 'remote.origin.url'], cwd)).out.trim() || (await git(['remote', 'get-url', 'origin'], cwd)).out.trim());
    const base = /^[0-9a-f]{40}$/.test(commit) ? commit : '';
    if (base && url && /^https?:\/\//.test(url)) {
      return { source: 'git', git: { url, branch: branch && branch !== 'HEAD' ? branch : '', commit: base }, base, repoRoot: top, relCwd };
    }
    // A repository without a remote the PC can clone: a copy, with the
    // server's commit kept as the base its work comes back on.
    return { source: 'copy', git: null, base, repoRoot: top, relCwd };
  }

  // ── The launcher (claude-ui.js's launchRemote) ──

  /** Why a PC cannot take a chat now, or ''. */
  function refusal(w) {
    if (!w) return 'That PC is not joined to this server (Workers tab).';
    if (!w.online) return `${w.name} is offline.`;
    if (!(w.caps || []).includes('chats')) return `${w.name} runs an older worker without chats. Update it on that PC.`;
    if (w.allowChats === false) return `${w.name} does not allow chats (its switch in the Workers tab).`;
    if (!(w.info && w.info.tools && w.info.tools.claude)) return CLAUDE_MISSING(w.name);
    return '';
  }

  /** PCs a new chat may run on now (online, chats allowed, claude there). */
  function offer(list) {
    return list.filter(w => !refusal(w)).map(w => ({ id: w.id, name: w.name, where: `worker:${w.id}` }));
  }

  /**
   * Start claude on a PC. Throws (with the reason) when that PC cannot take
   * it; else returns the process-like object at once, and the PC's
   * chat.started / chat.refused arrive on it later.
   */
  async function launch(where, { args = [], env = {}, cwd = '', chatId, project = '', resumeSessionId = '', factory = null, pty = null, command = '' } = {}) {
    const workerId = String(where || '').replace(/^worker:/, '');
    const w = worker(workerId);
    const why = refusal(w);
    if (why) throw new Error(why);
    if (!chatId) throw new Error('No chat id.');
    const src = await sourceOf(cwd);
    if (!existsSync(cwd)) throw new Error(`Folder does not exist: ${cwd}`);
    const prev = chats.get(chatId);
    // Its folder on this PC was removed by a cleanup (worker storage): the PC
    // makes it again from the project as it is now, so this is a new life of
    // the chat there. It starts from today's commit, and its work comes back
    // beside what the earlier life brought (another worktree and branch, see
    // lifeTag), never over it.
    // (A chat that never ran there and has no folder, noFolderAt, simply
    // starts: there was no earlier life to keep apart.)
    const again = !!(prev && prev.folderRemovedAt && prev.workerId === w.id);
    const life = ((prev && prev.life) || 1) + (again ? 1 : 0);
    const c = {
      chat: chatId, workerId: w.id, workerName: w.name, project: str(project, 120), cwd,
      source: src.source, git: src.git, base: prev && prev.base && prev.workerId === w.id && !again ? prev.base : src.base,
      repoRoot: src.repoRoot, relCwd: src.relCwd, factory: !!factory, pty: !!pty, notice: '',
      state: 'starting', createdAt: (prev && prev.createdAt) || iso(), startedAt: null, endedAt: null,
      pid: null, outBytes: 0, exitCode: null, error: '', offline: false,
      branch: (!again && prev && prev.branch) || '', worktree: (!again && prev && prev.worktree) || '', lastPull: (!again && prev && prev.lastPull) || null,
      ...(life > 1 ? { life } : {}),
      ...(prev && prev.title ? { title: prev.title } : {}),
      ...(again ? { remade: remadeText(prev, w.name) } : {}),
    };
    chats.set(chatId, c);
    const proc = makeProc(c);
    const size = pty ? { cols: clampCols(pty.cols), rows: clampRows(pty.rows) } : null;
    live.set(chatId, { proc, queue: [], queued: 0, lostTimer: null, killAfter: '', size, sentSize: size ? `${size.cols}x${size.rows}` : '' });
    const cleanEnv = {};
    for (const [k, v] of Object.entries(env || {})) if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(k) && typeof v === 'string') cleanEnv[k] = v;
    const sent = sendTo(w.id, {
      type: 'chat.spawn', chat: chatId, project: c.project || 'project', args: args.map(String),
      source: c.source, ...(c.git ? { git: c.git } : {}), ...(c.relCwd ? { cwd: c.relCwd } : {}),
      env: cleanEnv, ...(resumeSessionId ? { resumeSessionId: String(resumeSessionId) } : {}),
      // Terminal mode: claude in a pseudo-terminal there, its bytes as stdout.
      ...(size ? { pty: size } : {}),
      // A plain shell there instead of claude (an Empty Shell pane on a PC).
      ...(size && command === 'shell' ? { command: 'shell' } : {}),
    });
    if (!sent) { live.delete(chatId); c.state = 'ended'; c.error = 'Could not reach the PC.'; save(); throw new Error(`Could not reach ${w.name}.`); }
    save(); changed();
    return proc;
  }

  /** The ChildProcess-like object claude-ui drives. */
  function makeProc(c) {
    const proc = new EventEmitter();
    proc.pid = undefined;
    proc.stdout = new PassThrough();
    proc.stderr = new PassThrough();
    proc.exitCode = null;
    proc.stdin = new Writable({
      write(chunk, _enc, cb) { input(c, Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))); cb(); },
      // stdin closed: claude's stdin closes on the PC too (chat.in eof).
      final(cb) { input(c, null); cb(); },
    });
    proc.stdin.on('error', () => { /* never fatal */ });
    proc.kill = (sig = 'SIGTERM') => kill(c, sig);
    return proc;
  }

  const inMsg = (c, b) => (b === null ? { type: 'chat.in', chat: c.chat, eof: true } : { type: 'chat.in', chat: c.chat, b64: b.toString('base64') });
  /** Bytes for claude's stdin, or null for its end. */
  function input(c, b) {
    const l = live.get(c.chat);
    if (!l || c.state === 'ended') return;
    if (c.state === 'running' && !c.offline && !l.queue.length) {
      if (sendTo(c.workerId, inMsg(c, b))) return;
    }
    if (b === null) { l.queue.push(null); return; }
    // The PC is away (or still preparing): kept, in order, for when it is there.
    if (l.queued + b.length > QUEUE_MAX) { l.proc.stderr.write('[crundi] The PC is away and too much is waiting for it; this message was dropped.\n'); return; }
    l.queue.push(b); l.queued += b.length;
  }

  function flush(c) {
    const l = live.get(c.chat);
    if (!l || c.state !== 'running' || c.offline) return;
    while (l.queue.length) {
      const b = l.queue[0];
      if (!sendTo(c.workerId, inMsg(c, b))) return;
      l.queue.shift(); l.queued -= b ? b.length : 0;
    }
  }

  /**
   * The chat's title, kept on its record while its screen is open: a chat on
   * a PC has no transcript on this server to read a name from, so once it is
   * closed this is the only name its folder there has (the storage report).
   */
  function keepTitle(c) {
    let t = '';
    try { t = str(titleOf(c.chat), 200).trim(); } catch { /* a listener */ }
    if (!t || t === c.title) return false;
    c.title = t;
    return true;
  }

  function kill(c, sig) {
    const l = live.get(c.chat);
    if (!l || c.state === 'ended') return false;
    if (keepTitle(c)) save();
    const signal = sig === 'SIGINT' ? 'SIGINT' : sig === 'SIGKILL' ? 'SIGKILL' : 'SIGTERM';
    if (!c.offline && sendTo(c.workerId, { type: 'chat.kill', chat: c.chat, signal })) return true;
    // Away: it ends here now, and the PC is told when it is back.
    if (signal !== 'SIGINT') ended(c, null, null, 'Closed while the PC was away.');
    return true;
  }

  const clampCols = (n) => Math.max(10, Math.min(500, Number(n) | 0 || 120));
  const clampRows = (n) => Math.max(4, Math.min(300, Number(n) | 0 || 30));
  /** A terminal on a PC changed size: told now, or when the PC is there again. */
  function resize(c, cols, rows) {
    const l = live.get(c.chat);
    if (!l || !l.size || c.state === 'ended') return false;
    l.size = { cols: clampCols(cols), rows: clampRows(rows) };
    sendSize(c);
    return true;
  }
  function sendSize(c) {
    const l = live.get(c.chat);
    if (!l || !l.size || c.state !== 'running' || c.offline) return;
    const k = `${l.size.cols}x${l.size.rows}`;
    if (k === l.sentSize) return;
    if (sendTo(c.workerId, { type: 'chat.resize', chat: c.chat, cols: l.size.cols, rows: l.size.rows })) l.sentSize = k;
  }

  /** The chat ended (its exit, a refusal, or the PC staying away). */
  function ended(c, code, signal, why = '') {
    const l = live.get(c.chat);
    // Already over: the first reason stands (the server ended it for a copy
    // that failed; the PC's "closed while preparing" that follows says less).
    if (c.state === 'ended' && !l) return;
    keepTitle(c);
    c.state = 'ended'; c.endedAt = iso(); c.exitCode = code;
    // A file one of its tool calls was still waiting for is not coming.
    for (const u of [...uploads.values()]) if (u.chat === c.chat) u.fail('The chat ended before the file arrived.');
    if (why) c.error = why;
    live.delete(c.chat);
    if (l) {
      if (l.lostTimer) clearTimeout(l.lostTimer);
      const p = l.proc;
      p.exitCode = code;
      if (why) {
        try { p.stderr.write(`[crundi] ${why}\n`); } catch { /* closed */ }
        // Shown in the chat (claude-ui puts a process error there).
        if (p.listenerCount('error')) setImmediate(() => p.emit('error', new Error(why)));
      }
      try { p.stdout.end(); p.stderr.end(); } catch { /* closed */ }
      // After the stream's last data is through.
      setImmediate(() => { p.emit('exit', code, signal || null); p.emit('close', code, signal || null); });
    }
    save(); changed();
  }

  function onOut(c, m) {
    const l = live.get(c.chat);
    if (!l || typeof m.b64 !== 'string') return;
    const data = Buffer.from(m.b64, 'base64');
    if (m.stream === 'stderr') { try { l.proc.stderr.write(data); } catch { /* closed */ } return; }
    const off = typeof m.off === 'number' ? m.off : c.outBytes;
    if (off > c.outBytes) {
      // A gap (something was missed): from what we have.
      sendTo(c.workerId, { type: 'chat.attach', chat: c.chat, from: c.outBytes });
      return;
    }
    const skip = c.outBytes - off;
    if (skip >= data.length) return;
    const piece = skip ? data.subarray(skip) : data;
    c.outBytes += piece.length;
    try { l.proc.stdout.write(piece); } catch { /* closed */ }
  }

  // ── Sending the code (when the PC asks, exactly as for a job) ──
  // chat.need -> chat.bundle, chat.manifest -> chat.files, all WITHOUT req
  // (the pull answers come the other way, with req). A worker that asks in
  // job words (job = the chat id) is answered in job words. The serving is
  // workers-jobs.js's own (its bundle for the chat's commit, its copies.json rule).
  function serve(c, kind, arg, style) {
    if (!serveSource) return;
    const t = style === 'job' ? { type: kind === 'bundle' ? 'job.bundle' : 'job.files', idKey: 'job' } : { type: kind === 'bundle' ? 'chat.bundle' : 'chat.files', idKey: 'chat' };
    // The record this is for: a chat started again under the same id is another one.
    const mine = () => chats.get(c.chat) === c;
    const how = {
      ...t,
      // The code could not be sent. A chat that is still being started ends
      // here, with the reason (it used to wait out the PC's 10 minutes). One
      // that is running (a sync asked for the commit) carries on: its sync
      // reports the failure.
      fail: (why) => { if (mine() && c.state === 'starting') ended(c, -1, null, why); },
      // An older worker is not told why; it is told to stop waiting.
      stop: () => { if (mine() && c.state === 'starting') sendTo(c.workerId, { type: 'chat.kill', chat: c.chat, signal: 'SIGTERM' }); },
      // How far a copy is (null: over), and what it left out: lines in the chat.
      progress: (p) => { const l = mine() ? live.get(c.chat) : null; if (l) { try { l.proc.emit('prep', p ? { text: copyProgressText(p, c.workerName) } : { done: true }); } catch { /* a listener */ } } },
      skipped: (list, text) => {
        if (!mine()) return;
        const l = live.get(c.chat);
        if (l) { try { l.proc.emit('info', text); } catch { /* a listener */ } }
      },
    };
    Promise.resolve(serveSource(kind, { id: c.chat, workerId: c.workerId, project: c.project, git: c.git, root: c.cwd }, arg, how))
      .catch((err) => { log(`[workers] chat ${c.chat} source: ${err.message}`); how.stop(); how.fail(`Could not send the project to ${c.workerName}: ${err.message}`); });
  }

  // ── The chat's tools (the worker is its MCP server and relays here) ──

  // What a tool says of itself where that is about files: in a chat on a PC
  // a file the tool names is brought to the PC, or not named at all.
  const PC_WORDS = {
    widget_scope: 'Make a widget global, or put a global one back in its project. A global widget shows in every project, not only the one it was built in, and is pinned; with slot "chip" it stays in the top bar across projects and chats. Do this when the person asks for a widget to be available everywhere. In this chat (it runs on a PC): going global, the files in .crundi/widgets/<id>/ on this PC are brought to the server once more and copied into Crundi\'s own data there (covered by the backup); from then on nothing on this PC is read for the widget, no folder is named in the answer, and it is changed by what a call carries: widget_open with html, manifest and fixtures, and widget_set_data. Project data its sources read is NOT copied: it is still read where it is, in the project folder on the server; anything there that writes the widget\'s own data is the owner\'s to point at its new place. Back in its project (global: false), the server\'s .crundi/widgets/<id>/ is what it reads again, and the files in that folder on this PC are laid over it at the next widget_open, widget_get or widget_render. Read the note in the result.',
    media_list: 'List media files (images, PDFs, video/audio, or any file) attached within THIS project. Each item includes: id, originalName, mime, kind (image|pdf|video|audio|other), size, `link` (what it is attached to) and `linkStatus` (alive|deleted|none). This chat runs on a PC and the files are on the server, so no path is listed: media_get with an item\'s id brings a copy of that one file to this PC.',
    media_get: 'Get one media item by id (must belong to this project). This chat runs on a PC: the file is copied from the server to this PC, and `path` is where it is HERE (outside the project folder, so it is not part of the work that is brought back).',
  };
  const PC_MORE = {
    worker_run: ' In this chat (it runs on a PC): when the job brought files back, they are copied to this PC as one .tar.gz and artifacts.path is where it is here; the log stays on the server (worker_job action "log" gives its last part).',
    worker_job: ' In this chat (it runs on a PC): artifacts.path is a copy of the job\'s files on this PC (one .tar.gz); the log stays on the server, action "log" gives its last part.',
    widget_open: ' In this chat (it runs on a PC): the widget\'s files are the ones in .crundi/widgets/<id>/ in the project folder on this PC; they are brought to the server each time widget_open, widget_get or widget_render is called, and a file removed there is removed from the widget. html, manifest or fixtures given in the call are refused for a file that folder already holds (edit it there). File, sqlite and command sources read the server\'s project folder, not this PC\'s. A global widget is not built from any folder on a PC.',
  };
  function toolsFor(c) {
    return listedTools({ inChat: true, inFactory: !!c.factory })
      // Checked where the files are: on the PC, they are not here.
      .filter(t => t.name !== 'syntax_check')
      .map(t => (PC_WORDS[t.name] ? { ...t, description: PC_WORDS[t.name] } : PC_MORE[t.name] ? { ...t, description: t.description + PC_MORE[t.name] } : t));
  }

  // ── The files a call names, fetched from the PC ──
  //
  // The chat runs on the PC, so a path it gives a tool is a path THERE. For
  // the tools that read a file (PATH_TOOLS) the server asks the worker for
  // each path of the call, one at a time (`mcp.need`), receives it in pieces
  // (`mcp.file`) into the chat's media area, and gives the tool the copy.
  // The server never opens a path from a PC chat's arguments on its own disk.
  //
  // A link that drops mid-file: the worker sends its unanswered mcp.call
  // again on the new link (same req), the tool is still not run (mcpOnce),
  // and the file is asked for again from the byte the server has.
  const uploads = new Map();   // `${worker}:${req}` -> the file being received

  function pcFileProblem(c, u, m, limit) {
    const where = str(m.resolved, 600) || u.path;
    const detail = str(m.detail, 300);
    switch (String(m.error)) {
      case 'missing': return `${where} does not exist on ${c.workerName}.`;
      case 'unreadable': return `${where} could not be read on ${c.workerName}: ${detail || 'it cannot be opened'}`;
      case 'folder': return `${where} is a folder on ${c.workerName}, not a file.`;
      case 'too-large': return limit.say(pcFileName(m.name || where), Number(m.size) || 0, !!m.folder);
      case 'not-named': return `${c.workerName} did not send ${u.path}: it is not a file this call names.`;
      default: return `${where} could not be sent from ${c.workerName}: ${detail || str(m.error, 80) || 'unknown error'}`;
    }
  }

  /**
   * One path of a call, fetched from the PC into a folder of its own.
   * Resolves { ok: true, local, slot } or { ok: false, error }.
   */
  function fetchPcFile(c, req, plan, path, id, { limits, pcFileSlot, dropPcFile, partName }) {
    return new Promise((resolve) => {
      const k = `${c.workerId}:${req}`;
      const limit = limits[plan.limit] || limits.file;
      const slot = pcFileSlot(c.chat);
      if (!slot) { resolve({ ok: false, error: 'This is not a Crundi chat, so there is nowhere to keep the file.' }); return; }
      // Its name while it arrives (chat-media.js PC_PART: a slot holding one is not tidied away).
      const part = join(slot, partName);
      let fd = null;
      try { fd = openSync(part, 'w', 0o600); } catch (err) { dropPcFile(slot); resolve({ ok: false, error: `The server could not store the file: ${err.message}` }); return; }
      const u = { chat: c.chat, id, path, slot, received: 0, timer: null };
      // A large file takes a while: one line in the chat says how far it is,
      // rewritten about once a second and taken away when it is here (the
      // line a project copy uses, so every client shows it already).
      let saidAt = 0, said = false;
      const say = (name, size) => {
        if (size < pcFileProgressMin || now() - saidAt < pcFileProgressMs) return;
        saidAt = now(); said = true;
        const l = live.get(c.chat);
        if (l) { try { l.proc.emit('prep', { text: `Sending ${name} from ${c.workerName}: ${sizePair(u.received, size)}` }); } catch { /* a listener */ } }
      };
      const finish = (r) => {
        if (uploads.get(k) !== u) return;
        uploads.delete(k);
        clearTimeout(u.timer);
        if (fd !== null) { try { closeSync(fd); } catch { /* closed */ } fd = null; }
        if (said) { const l = live.get(c.chat); if (l) { try { l.proc.emit('prep', { done: true }); } catch { /* a listener */ } } }
        if (!r.ok) dropPcFile(slot);
        resolve(r.ok ? { ...r, slot } : r);
      };
      const arm = () => {
        clearTimeout(u.timer);
        u.timer = setTimeout(() => finish({ ok: false, error: `${path} did not arrive from ${c.workerName}: nothing came for ${mins(pcFileIdleMs)}.` }), pcFileIdleMs);
        u.timer.unref?.();
      };
      // Ask (again): from the byte we have, so a drop costs one piece, not the file.
      u.ask = () => {
        arm();
        sendTo(c.workerId, { type: 'mcp.need', req, chat: c.chat, id, path, from: u.received, max: limit.bytes, ...(plan.folder ? { folder: true, folderMax: limit.folderBytes || limit.bytes } : {}) });
      };
      u.fail = (error) => finish({ ok: false, error });
      u.piece = async (m) => {
        if (m.id !== id) return;
        if (m.error) { finish({ ok: false, error: pcFileProblem(c, u, m, limit), code: str(m.error, 40) }); return; }
        const off = Number(m.off);
        // Not the next byte: one we have already (a piece sent twice) is
        // dropped; one further on means something was lost, so ask from here.
        if (off !== u.received) { if (off > u.received) u.ask(); return; }
        const data = Buffer.from(String(m.b64 || ''), 'base64');
        const folder = !!m.folder && !!plan.folder;
        // A folder's limit is on its files; the tar that carries them may be larger by its own overhead.
        const most = folder ? (limit.folderBytes || limit.bytes) + PC_TAR_SLACK : limit.bytes;
        if (u.received + data.length > most) { finish({ ok: false, error: limit.say(pcFileName(m.name || path), u.received + data.length, folder) }); return; }
        try { if (data.length) writeSync(fd, data); } catch (err) { finish({ ok: false, error: `The server could not store ${pcFileName(m.name || path)}: ${err.message}` }); return; }
        u.received += data.length;
        arm();
        if (!folder) say(pcFileName(m.name || path), Number(m.size) || 0);
        if (!m.last) return;
        if (Number(m.size) !== u.received) { finish({ ok: false, error: `${path} arrived incomplete from ${c.workerName} (${u.received} of ${Number(m.size) || 0} bytes).` }); return; }
        // What the PC calls it: said in every error from here on, never the copy's place on this server.
        const where = str(m.resolved, 600) || path;
        // An empty file, for a tool that refuses one itself: refused here, in the PC's terms.
        if (!folder && u.received === 0 && plan.empty === false) { finish({ ok: false, error: `${where} is empty on ${c.workerName}.` }); return; }
        clearTimeout(u.timer);
        try { closeSync(fd); } catch { /* closed */ } fd = null;
        // Under the name it has on the PC, so every tool that shows a name shows that one.
        const name = pcFileName(m.name || path);
        const local = join(slot, name);
        try {
          if (!folder) renameSync(part, local);
          else {
            // A folder came as a tar of what is in it: unpacked under its own name.
            const why = await unsafeTar(part);
            if (why) throw new Error(why);
            mkdirSync(local, { recursive: true });
            const x = await run('tar', ['-xf', part, '--no-same-owner', '-C', local], local);
            if (!x.ok) throw new Error(`the PC's folder could not be unpacked (${(x.err || '').slice(0, 200)})`);
            try { unlinkSync(part); } catch { /* gone */ }
            // The limit is on the files: checked on what was unpacked, whatever the PC said they add up to.
            const unpacked = folderBytesOf(local);
            if (unpacked > (limit.folderBytes || limit.bytes)) { finish({ ok: false, error: limit.say(name, unpacked, true) }); return; }
          }
        } catch (err) { finish({ ok: false, error: `${path} from ${c.workerName} could not be stored: ${err.message}` }); return; }
        finish({ ok: true, local, where });
      };
      uploads.set(k, u);
      u.ask();
    });
  }

  /** The sum of the files under a folder. */
  function folderBytesOf(dir) {
    let n = 0;
    try { for (const e of readdirSync(dir, { withFileTypes: true })) n += e.isDirectory() ? folderBytesOf(join(dir, e.name)) : e.isFile() ? statSync(join(dir, e.name)).size : 0; } catch { /* gone */ }
    return n;
  }

  /** `mcp.file` from a PC: a piece of the file its call is waiting on, or why there is none. */
  function onPcFile(w, m) {
    const u = uploads.get(`${w.id}:${str(m.req, 80)}`);
    if (u) Promise.resolve(u.piece(m)).catch((err) => u.fail(`The file could not be stored: ${err.message}`));
  }

  async function callTool(c, tool, args, { req = '' } = {}) {
    const name = String(tool || '');
    if (!name) return { ok: false, error: 'No tool named.' };
    if (name === 'syntax_check') return { ok: false, error: 'syntax_check is not available in a chat on a PC; run the checker in the shell there.' };
    let own = {};
    try { own = args && typeof args === 'object' && !Array.isArray(args) ? JSON.parse(JSON.stringify(args)) : {}; } catch { own = {}; }
    const plan = Object.prototype.hasOwnProperty.call(PATH_TOOLS, name) ? PATH_TOOLS[name] : null;
    const slots = [];
    const copies = [];  // { local, slot, where }: each copy, and what the PC calls that file
    let media = null;   // chat-media.js, once a file has been fetched
    // Never a chat's own to say (see the widget tools below).
    delete own.pcSource; delete own.pcGone; delete own.pcBy;
    // A widget's files are in the chat's folder ON THE PC: brought up before
    // a tool that reads them runs, so no call reads the server's copy while
    // the chat believes it is working on its own.
    let widget = null;   // { id, dir (as the chat names it), state: 'up' | 'none' | 'old-worker' | 'global', local }
    if (name.startsWith('widget_') && name !== 'widget_guide' && name !== 'widget_list') {
      const wid = String(own.id || '').toLowerCase();
      if (WIDGET_ID.test(wid)) {
        // As the chat names it: claude runs in the chat's folder (in relCwd of it, when the project is a sub-folder).
        const up = c.relCwd ? c.relCwd.split('/').filter(Boolean).map(() => '..').join('/') + '/' : '';
        widget = { id: wid, dir: `${up}.crundi/widgets/${wid}`, state: 'none', local: '' };
        // A global widget's files are in the server's own data, in no project
        // folder: nothing on a PC is read for it, or laid over it.
        let isGlobal = false;
        try { const ws = await widgetStoreModule(); isGlobal = ws.resolveScope(c.project, wid) === ws.GLOBAL; } catch { isGlobal = false; }
        if (isGlobal) widget.state = 'global';
        else if (!(worker(c.workerId)?.caps || []).includes(CAP_WIDGET_FILES)) widget.state = 'old-worker';
        else if (WIDGET_READS.has(name) && req) {
          media = await chatMediaModule();
          const limits = { widget: { bytes: WIDGET_FOLDER_BYTES, folderBytes: WIDGET_FOLDER_BYTES, say: (n, size) => `${widget.dir} on ${c.workerName} is ${mbText(size)}; a widget's folder can be at most ${mbText(WIDGET_FOLDER_BYTES)}.` } };
          const got = await fetchPcFile(c, req, { limit: 'widget', folder: true }, widget.dir, 'widget', { limits, pcFileSlot: media.pcFileSlot, dropPcFile: media.dropPcFile, partName: media.PC_PART });
          if (got.ok) {
            // What the call carries for a file the PC's folder holds: the
            // folder is what the widget is built from in this chat, so the
            // PC's file would replace it again at the next widget call.
            // Refused, with nothing changed, and said where to edit it.
            const clash = [];
            if (name === 'widget_open') {
              if (own.html !== undefined && existsSync(join(got.local, 'index.html'))) clash.push(['html', 'index.html']);
              if (own.manifest && existsSync(join(got.local, 'widget.json'))) clash.push(['manifest', 'widget.json']);
              for (const k of Object.keys(own.fixtures && typeof own.fixtures === 'object' ? own.fixtures : {})) if (existsSync(join(got.local, 'fixtures', `${k}.json`))) clash.push([`fixtures.${k}`, `fixtures/${k}.json`]);
            }
            if (clash.length) {
              media.dropPcFile(got.slot);
              const files = clash.map((x) => `${widget.dir}/${x[1]}`).join(', ');
              return { ok: false, error: `widget_open was not run, and nothing was changed: it gave ${clash.map((x) => x[0]).join(', ')}, but ${files} ${clash.length === 1 ? 'is' : 'are'} on ${c.workerName}, and the files in that folder are what this widget is built from in this chat (they are brought to the server at every widget_open, widget_get and widget_render, and would replace what the call gave). Edit ${clash.length === 1 ? 'that file' : 'those files'} on this PC and call widget_open without ${clash.length === 1 ? 'it' : 'them'}, or remove ${clash.length === 1 ? 'it' : 'them'} there first.` };
            }
            slots.push(got.slot); widget.state = 'up'; widget.local = got.local;
          }
          // Not there (yet, or any more): the same as an empty folder. Nothing
          // to bring, and what this chat brought before goes from the widget.
          else if (got.code === 'missing') widget.gone = true;
          else return { ok: false, error: `${name} was not run: the widget's folder on ${c.workerName} could not be brought to the server. ${got.error}` };
        }
      }
    }
    if (plan) {
      // Only a path that will be fetched from the PC may stay in the arguments.
      const good = (p) => typeof p === 'string' && !!p.trim();
      if ('path' in own && !good(own.path)) delete own.path;
      if ('paths' in own) own.paths = Array.isArray(own.paths) ? own.paths.filter(p => good(p) || (p && typeof p === 'object' && good(p.path))) : [];
      const named = pathArgsOf(name, own);
      if (named.length) {
        if (!(worker(c.workerId)?.caps || []).includes(CAP_MCP_FILES)) {
          return { ok: false, error: `${name} needs the worker on ${c.workerName} to be updated: it cannot send files from the PC yet. Nothing was read, and nothing on the server was used in its place.` };
        }
        if (!req) return { ok: false, error: 'This call cannot fetch files from the PC.' };
        media = await chatMediaModule();
        const most = name.startsWith('show_') ? media.MAX_PER_CALL : MAX_PC_PATHS;
        if (named.length > most) return { ok: false, error: `At most ${most} in one call; you gave ${named.length}. Split them, or pick the ones that matter.` };
        let limits = await pcLimits();
        if (pcLimitOverrides) { limits = { ...limits }; for (const [key, o] of Object.entries(pcLimitOverrides)) if (limits[key] && o) limits[key] = { ...limits[key], ...o }; }
        const how = { limits, pcFileSlot: media.pcFileSlot, dropPcFile: media.dropPcFile, partName: media.PC_PART };
        for (const [i, p] of named.entries()) {
          const got = await fetchPcFile(c, req, plan, p.path, i, how);
          if (!got.ok) { for (const sl of slots) media.dropPcFile(sl); return { ok: false, error: named.length > 1 ? `Item ${i + 1}: ${got.error}` : got.error }; }
          slots.push(got.slot);
          copies.push({ local: got.local, slot: got.slot, where: got.where });
          p.set(got.local);
        }
      }
    }
    let result = null;
    try {
      const a = prepareToolArgs(name, own, {
        CRUNDI_PROJECT: c.project, CRUNDI_CHAT_ID: c.chat, CRUNDI_CHAT_TOKEN: chatToken(c.chat, c.project),
      });
      const { url, key } = api() || {};
      if (!url || !key) return { ok: false, error: 'The server is not ready for tool calls yet.' };
      if (widget && widget.local) a.pcSource = widget.local;
      else if (widget && widget.gone) a.pcGone = true;
      // Which chat brought it, in which life of its folder there: a folder a
      // cleanup removed and the PC made again is not one the chat emptied.
      if (widget && (widget.local || widget.gone)) a.pcBy = c.chat + lifeTag(c);
      result = await postJson(new URL('/api/mcp/call', url).href, { tool: name, args: a }, { 'X-Api-Key': key });
      // A tool that names its input in an error names the copy it was given,
      // a place on this server the chat on the PC has never heard of. Say
      // the file as the PC knows it.
      if (result && !result.ok && typeof result.error === 'string' && copies.length) {
        let e = result.error;
        for (const cp of copies) e = e.split(cp.local).join(cp.where).split(cp.slot + sep).join('').split(cp.slot).join(cp.where);
        result.error = e;
      }
      // What the answer says of files and folders is put in the PC's terms:
      // a file is sent there, a folder of the project is named as the chat
      // has it, and nothing is left that names a place on this server.
      result = await resultForPc(c, name, result, { req, widget, copies });
      return result;
    } finally {
      if (slots.length) {
        const ok = !!(result && result.ok);
        // What the tool copied for itself, or did not take at all, goes now.
        // A copy show_file refers to stays with the chat's media; one a
        // half-hour link points at goes a little after the link.
        if (!ok || !plan || plan.keep === 'call') for (const sl of slots) media.dropPcFile(sl);
        else if (plan.keep === 'link') { const t = setTimeout(() => { for (const sl of slots) media.dropPcFile(sl); }, pcLinkKeepMs); t.unref?.(); }
        try { media.prunePcFiles(c.chat); } catch { /* next time */ }
      }
    }
  }

  // ── What a tool's answer names, in the PC's terms ──
  //
  // The tools run on this server, so an answer that names a file names one
  // HERE, and the chat's own file tools run on the PC. Three things are done
  // to every answer before it goes to a chat on a PC (resultForPc):
  //
  //   - a file the chat is meant to open (a media item, a job's artifacts)
  //     is sent to the PC, and the answer names where it is there
  //     (`mcp.give` -> `mcp.take` -> `mcp.part`... -> `mcp.kept`). Its size is
  //     checked here before a byte is sent; a file that cannot go is said in
  //     plain words, with no path;
  //   - a path that is of no use on the PC (a job's log, where a skill or a
  //     service is kept on the server, the paths of a list) is left out;
  //   - a path inside the chat's project is named as the chat has it (its
  //     own folder on the PC is a checkout of that project), and whatever
  //     still names this server's data folder is taken out, so no tool, old
  //     or new, hands a chat on a PC a place on this server.
  //
  // A link that drops mid-file: as with a file coming from the PC, the
  // worker sends its unanswered mcp.call again, the tool is not run again
  // (mcpOnce), the file is offered again, and the PC says from which byte.
  const gives = new Map();     // `${worker}:${req}` -> the file being given
  // What was brought before, so the same file is not SENT twice: the slot it
  // went to, by PC and chat. Never an answer by itself: the same slot is
  // offered again, and the PC says whether it still has the file there
  // (`mcp.kept` at once) or wants it again (`mcp.take`).
  const given = new Map();     // `${worker}|${chat}` -> Map(`${file}|${size}|${mtime}` -> slot)

  const needsGive = (c, what) => `${what} needs the worker on ${c.workerName} to be updated: it cannot take files from the server yet. Nothing was sent, and no path on the server is given in its place.`;

  function giveProblem(c, name, size, m) {
    const detail = str(m.detail, 300);
    switch (String(m.error)) {
      case 'no-room': return `${c.workerName} has not enough room for ${name} (${mbText(size)})${detail ? `: ${detail}` : ''}. Nothing was kept there.`;
      case 'too-large': return `${name} is ${mbText(size)}, more than ${c.workerName} takes in one file${detail ? ` (${detail})` : ''}. Nothing was sent.`;
      case 'unwritable': return `${c.workerName} could not store ${name}: ${detail || 'its folder cannot be written'}`;
      case 'not-waiting': return `${c.workerName} is not waiting for this call any more, so ${name} was not sent.`;
      case 'incomplete': return `${name} arrived incomplete on ${c.workerName}${detail ? ` (${detail})` : ''}.`;
      default: return `${name} could not be brought to ${c.workerName}: ${detail || str(m.error, 80) || 'unknown error'}`;
    }
  }

  /**
   * One file of this server, sent to the PC a chat runs on.
   * Resolves { ok: true, path (on the PC), size } or { ok: false, error }.
   */
  function givePcFile(c, req, id, { file, name, most, what }) {
    return new Promise((resolve) => {
      const shown = pcFileName(name || file);
      let size = 0, mtime = 0;
      try { const st = statSync(file); if (!st.isFile()) throw new Error('not a file'); size = st.size; mtime = st.mtimeMs; }
      catch { resolve({ ok: false, error: `${shown} is not on the server any more, so it could not be brought to ${c.workerName}.` }); return; }
      // Brought already to this chat on this PC, and not changed since: offered
      // to the slot it went to, so a PC that still has it there takes nothing.
      const memo = `${file}|${size}|${mtime}`;
      const memos = `${c.workerId}|${c.chat}`;
      const hadSlot = given.get(memos)?.get(memo) || '';
      // Checked here, before anything is sent.
      if (size > most && !hadSlot) { resolve({ ok: false, error: `${shown} is ${mbText(size)}; a file brought to a PC can be at most ${mbText(most)}. Nothing was sent.` }); return; }
      if (!(worker(c.workerId)?.caps || []).includes(CAP_MCP_GIVE)) { resolve({ ok: false, error: needsGive(c, what) }); return; }
      if (!req) { resolve({ ok: false, error: 'This call cannot bring files to the PC.' }); return; }
      const k = `${c.workerId}:${req}`;
      const g = { chat: c.chat, id, slot: hadSlot || randomBytes(8).toString('hex'), name: shown, size, timer: null, turn: 0, sent: 0, acked: 0 };
      let saidAt = 0, said = false;
      const say = () => {
        if (size < pcFileProgressMin || now() - saidAt < pcFileProgressMs) return;
        saidAt = now(); said = true;
        const l = live.get(c.chat);
        if (l) { try { l.proc.emit('prep', { text: `Sending ${shown} to ${c.workerName}: ${sizePair(g.sent, size)}` }); } catch { /* a listener */ } }
      };
      const finish = (r) => {
        if (gives.get(k) !== g) return;
        gives.delete(k);
        clearTimeout(g.timer);
        g.turn++;   // whatever is still reading the file stops
        if (said) { const l = live.get(c.chat); if (l) { try { l.proc.emit('prep', { done: true }); } catch { /* a listener */ } } }
        if (r.ok) { if (!given.has(memos)) given.set(memos, new Map()); given.get(memos).set(memo, g.slot); }
        resolve(r);
      };
      const arm = () => {
        clearTimeout(g.timer);
        g.timer = setTimeout(() => finish({ ok: false, error: `${shown} did not reach ${c.workerName}: nothing was heard from it for ${mins(pcFileIdleMs)}.` }), pcFileIdleMs);
        g.timer.unref?.();
      };
      // Offer it (again): the PC answers with the byte it has, so a drop costs one piece, not the file.
      g.offer = () => { arm(); sendTo(c.workerId, { type: 'mcp.give', req, chat: c.chat, id, slot: g.slot, name: shown, size }); };
      g.fail = (error) => finish({ ok: false, error });
      const send = async (from, turn) => {
        let fd = null;
        const mine = () => g.turn === turn && gives.get(k) === g;
        try {
          fd = openSync(file, 'r');
          const buf = Buffer.allocUnsafe(GIVE_PIECE);
          for (let off = from; mine();) {
            // Not faster than the link takes it.
            // ...nor further ahead of what the PC has written than the window.
            while (bufferedOf(c.workerId) > GIVE_BUFFER_MAX || off - g.acked >= GIVE_WINDOW) { await new Promise((r) => setTimeout(r, 10)); if (!mine()) return; }
            const want = Math.min(GIVE_PIECE, size - off);
            const got = want ? readSync(fd, buf, 0, want, off) : 0;
            if (got < want) { finish({ ok: false, error: `${shown} changed on the server while it was being sent to ${c.workerName}.` }); return; }
            const last = off + got >= size;
            // No link: the PC sends its call again when it is back, and says from where.
            if (!sendTo(c.workerId, { type: 'mcp.part', req, id, off, b64: buf.subarray(0, got).toString('base64'), last })) return;
            off += got; g.sent = off;
            arm(); say();
            if (last) return;
            await new Promise((r) => setImmediate(r));
          }
        } catch (err) { finish({ ok: false, error: `${shown} could not be read on the server: ${err.code || err.message}` }); }
        finally { if (fd !== null) { try { closeSync(fd); } catch { /* closed */ } } }
      };
      g.take = (m) => {
        if (m.id !== id) return;
        if (m.error) { finish({ ok: false, error: giveProblem(c, shown, size, m) }); return; }
        arm();
        // (Over the limit, and the PC does not have it after all: not sent.)
        if (size > most) { finish({ ok: false, error: `${shown} is ${mbText(size)}; a file brought to a PC can be at most ${mbText(most)}. Nothing was sent.` }); return; }
        const from = Math.max(0, Math.min(size, Math.floor(Number(m.from) || 0)));
        g.acked = from;
        send(from, ++g.turn);
      };
      // `mcp.got`: how much of it the PC has written.
      g.got = (m) => { if (m.id !== id) return; const n = Math.floor(Number(m.received) || 0); if (n > g.acked) { g.acked = Math.min(size, n); arm(); } };
      g.kept = (m) => {
        if (m.id !== id) return;
        if (m.error) { finish({ ok: false, error: giveProblem(c, shown, size, m) }); return; }
        const where = str(m.path, 2000);
        finish(where ? { ok: true, path: where, size } : { ok: false, error: `${c.workerName} did not say where it kept ${shown}.` });
      };
      gives.set(k, g);
      g.offer();
    });
  }

  /** `mcp.take` / `mcp.kept` from a PC: about a file it is being given. */
  function onPcGive(w, m) {
    const g = gives.get(`${w.id}:${str(m.req, 80)}`);
    if (!g) return;
    if (m.type === 'mcp.take') g.take(m); else if (m.type === 'mcp.got') g.got(m); else g.kept(m);
  }

  /** What was brought to a chat's PC is gone with its folder there (a cleanup): brought again when asked. */
  const forgetGiven = (chatId) => { for (const k of [...given.keys()]) if (k.endsWith(`|${chatId}`)) given.delete(k); };

  /** Every string in a value (deep), mapped; keys untouched. */
  function mapStrings(v, fn, depth = 0) {
    if (typeof v === 'string') return fn(v);
    if (!v || typeof v !== 'object' || depth > 12) return v;
    if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) v[i] = mapStrings(v[i], fn, depth + 1); return v; }
    for (const k of Object.keys(v)) v[k] = mapStrings(v[k], fn, depth + 1);
    return v;
  }
  /** Remove, anywhere in a value, the given keys where they hold an absolute path. */
  function dropPaths(v, keys, depth = 0) {
    if (!v || typeof v !== 'object' || depth > 12) return;
    for (const k of Array.isArray(v) ? v.keys() : Object.keys(v)) {
      const x = v[k];
      if (typeof x === 'string' && !Array.isArray(v) && keys.includes(k) && (isAbsolute(x) || /^[A-Za-z]:[\\/]/.test(x))) delete v[k];
      else dropPaths(x, keys, depth + 1);
    }
  }
  // Where a path in a text ends: at a space, a quote, or what closes a sentence part.
  const PATH_END = /[\s"'`<>|;,)\]}]/;
  /** In `text`, every path that starts with `root` (the folder itself, or something in it), given to `fn`. */
  function replacePaths(text, root, fn) {
    if (!root || !text.includes(root)) return text;
    // A value that is nothing but a path (a field like `path`): all of it, spaces in a name too.
    if (text.startsWith(root) && (text.length === root.length || text[root.length] === '/' || text[root.length] === '\\') && !/[\n"<>|]|[.:;,] /.test(text)) return fn(text);
    let out = '', at = 0;
    for (;;) {
      const i = text.indexOf(root, at);
      if (i < 0) return out + text.slice(at);
      const after = text[i + root.length];
      // Only the folder, or a path in it: not another folder whose name starts the same.
      if (after !== undefined && after !== '/' && after !== '\\' && !PATH_END.test(after)) { out += text.slice(at, i + root.length); at = i + root.length; continue; }
      let end = i + root.length;
      while (end < text.length && !PATH_END.test(text[end])) end++;
      // (A full stop that ends a sentence is not part of the path.)
      let path = text.slice(i, end);
      const dot = /[.:]+$/.exec(path);
      if (dot && path.length - dot[0].length >= root.length) { path = path.slice(0, -dot[0].length); end -= dot[0].length; }
      out += text.slice(at, i) + fn(path);
      at = end;
    }
  }

  /**
   * A tool's answer, for a chat on a PC (see the head of this part).
   * `widget`: what callTool found out about the widget's folder on the PC.
   */
  async function resultForPc(c, name, result, { req = '', widget = null, copies = [] } = {}) {
    if (!result || typeof result !== 'object') return result;
    const pc = c.workerName;
    const limits = { ...PC_GIVE_LIMITS, ...(pcGiveOverrides || {}) };
    // The files to send, found before anything is rewritten: [holder, key, file, name, most, what]
    const bring = [];
    const notes = [];
    switch (name) {
      case 'media_get': {
        const it = result.ok && result.item && typeof result.item === 'object' ? result.item : null;
        if (it && typeof it.path === 'string' && it.path) bring.push({ on: it, file: it.path, name: it.originalName || basename(it.path), most: limits.media, what: 'media_get', must: true });
        break;
      }
      case 'media_list': {
        dropPaths(result, ['path']);
        if (result.ok) result.note = `This chat runs on ${pc}: the files are on the server, so no path is listed. media_get with an item's id brings a copy of that one file to this PC and says where it is.`;
        break;
      }
      case 'media_add_path': {
        dropPaths(result, ['path']);
        if (result.ok) result.note = `A copy is kept in the project's media on the server; the file on ${pc} stays where it is.`;
        break;
      }
      case 'worker_run': case 'worker_job': {
        // The job is the answer itself, or (action "cancel") in `job`.
        for (const j of [result, result.job].filter((x) => x && typeof x === 'object' && !Array.isArray(x))) {
          // Its log is a file on the server: its text is what a chat reads (`tail`, or worker_job action "log").
          if (typeof j.log === 'string') { delete j.log; if (result.ok) j.logNote = 'The log is kept on the server: worker_job with action "log" gives its last part.'; }
          const a = j.artifacts && typeof j.artifacts === 'object' ? j.artifacts : null;
          if (a && typeof a.path === 'string' && a.path) {
            if (a.expired) delete a.path;
            else bring.push({ on: a, file: a.path, name: basename(a.path), most: limits.artifacts, what: 'The job\'s artifacts', must: false });
          }
        }
        break;
      }
      case 'skill_get': case 'skill_list': {
        const before = JSON.stringify(result);
        dropPaths(result, ['path']);
        if (result.ok && JSON.stringify(result) !== before) result.note = name === 'skill_get'
          ? `This chat runs on ${pc}: the skill's folder is on the server. Read one of its files with skill_get and its path (as listed in files).`
          : `This chat runs on ${pc}: the skills are kept on the server, so their folders are not listed.`;
        break;
      }
      // (A service runs on the server by design: where it is kept there is of no use on a PC.)
      case 'list_services': dropPaths(result, ['projectPath', 'cwd']); break;
      default: break;
    }
    // The server's own folders, as they may be named in an answer.
    const roots = [...new Set([c.cwd, c.repoRoot].filter(Boolean).map((p) => resolvePath(p)))].sort((a, b) => b.length - a.length);
    const here = resolvePath(c.cwd || c.repoRoot || '.');
    const data = resolvePath(dataDir);
    let leaked = false;
    const sent = new Set(bring.map((b) => b.file));
    // A widget's folder: the server's is wherever the PROJECT is here (not always where this chat's folder is: a
    // factory run's chat works in a worktree), and the chat's is in its own folder on the PC. A global widget's
    // is in the server's data, and on no PC.
    // Global (before this call, or made so by it: widget_scope says which): its files are in the server's own
    // data. Where they are there is of no use on a PC and is left out HERE, by design (it is not a leak to log).
    const globalWidget = !!widget && result.ok !== false && (name === 'widget_scope' ? result.scope === 'global' : widget.state === 'global' || (typeof result.sourceDir === 'string' && isAbsolute(result.sourceDir) && !result.sourceDir.split(sep).join('/').endsWith(`/.crundi/widgets/${widget.id}`)));
    if (globalWidget) { delete result.sourceDir; delete result.leftInProject; }
    const each = 'widget_open, widget_get or widget_render';
    if (widget && result.ok !== false) {
      // What the tool says to do next is written for a chat on the server (edit the files, they reload on save):
      // here the files are on the PC and reach the server only when a widget tool is called.
      if (Array.isArray(result.next)) {
        result.next = result.next.map((line) => {
          if (typeof line !== 'string') return line;
          if (/^Edit the files in sourceDir; the widget reloads on save\./.test(line)) {
            return globalWidget || widget.state === 'old-worker'
              ? 'Change it with widget_open (html, manifest, fixtures) and widget_set_data. Call widget_render to see it before you say it is done.'
              : `Write the widget's files in ${widget.dir}/ on this PC: they are used at the next ${each} (nothing reloads on save here). Call widget_render to see it before you say it is done.`;
          }
          if (/It hot-reloads on save\.$/.test(line)) {
            return globalWidget || widget.state === 'old-worker'
              ? 'Give its markup with widget_open html (a body fragment: markup, <style>, <script>).'
              : line.replace(/It hot-reloads on save\.$/, `On this PC; it is used at the next ${each}.`);
          }
          return line;
        });
      }
    }
    const widgetSrc = widget && typeof result.sourceDir === 'string' && isAbsolute(result.sourceDir) ? result.sourceDir : '';
    // What the PC itself called a file (an error says "<that path> does not exist on <PC>") is the PC's, wherever
    // it is: never mistaken for a place here, also when PC and server are one machine and the paths look alike.
    const theirs = [...new Set(copies.map((cp) => cp && cp.where).filter((p) => typeof p === 'string' && p))].sort((a, b) => b.length - a.length);
    const mark = (i) => `\u0000pc${i}\u0000`;
    mapStrings(result, (text) => {
      if (sent.has(text)) return text;   // put right below, when the file is on the PC
      let t = text;
      theirs.forEach((p, i) => { t = t.split(p).join(mark(i)); });
      if (widgetSrc && !globalWidget) t = replacePaths(t, widgetSrc, (p) => widget.dir + p.slice(widgetSrc.length).split(sep).join('/'));
      // In the project: as the chat has it (its folder on the PC is that project; claude runs where c.cwd is here).
      for (const root of roots) t = replacePaths(t, root, (p) => (relative(here, p).split(sep).join('/') || '.'));
      // Anywhere else in this server's data: not handed out.
      t = replacePaths(t, data, () => { leaked = true; return '(a file on the server)'; });
      theirs.forEach((p, i) => { t = t.split(mark(i)).join(p); });
      return t;
    });
    if (leaked) log(`[workers] ${name} named a place in the server's data folder to a chat on ${pc}: taken out of its answer`);
    for (const b of bring) {
      const got = await givePcFile(c, req, bring.indexOf(b), b);
      if (got.ok) { b.on.path = got.path; b.on.onPc = pc; continue; }
      // A file the call was FOR: the call fails, in plain words, with no path.
      if (b.must) return { ok: false, error: got.error };
      // One that came with something else (a job's state): that still stands, and it says why the file is not here.
      delete b.on.path;
      b.on.notBrought = got.error;
    }
    if (widget && result.ok !== false) {
      const kinds = Object.values(result.sources && typeof result.sources === 'object' ? result.sources : {}).map((s) => s && s.kind);
      if (globalWidget) {
        // One thing is said of a global widget, and it is what happens: nothing on this PC is read for it.
        if (name === 'widget_scope') {
          result.note = `Now global: it shows in every project and is pinned; slot "chip" keeps it in the top bar everywhere. Its files were copied into Crundi's own data on the server${widget.state === 'up' ? ` (with what was in ${widget.dir} on this PC, brought up once more for this call)` : ''}, and it is built and fed from that copy from now on. ${result.stillReadFromProject ? 'Project data is not copied: the sources in stillReadFromProject still read those files in the project folder ON THE SERVER. ' : ''}Its commands still run in the project it came from, on the server.`;
        }
        notes.push(`This widget is global: its files are kept on the server, in no project folder, and nothing on this PC is read for it (not ${widget.dir} either). From this chat it is changed by what a call carries: widget_open with html, manifest and fixtures, and values pushed with widget_set_data.`);
      } else if (name === 'widget_scope' && widget.state !== 'old-worker') {
        result.note = `Back in its project only: on the server its global files were copied over the project's .crundi/widgets/${widget.id} folder, which is what it reads again.`;
        notes.push(`This chat runs on ${pc}: ${widget.state === 'up' ? `the files in ${widget.dir} on this PC were brought up before that and` : `files in ${widget.dir} on this PC`} are laid over the widget at the next ${each}. If the global copy was newer than what is on this PC, bring this PC's files in line first, or remove them here.`);
      } else if (widget.state === 'up') notes.push(`This chat runs on ${pc}: the widget's files are the ones in ${widget.dir} on this PC. They are brought to the server each time widget_open, widget_get or widget_render is called (now too); files the server made itself (a starter, the manifest a call carried) are not put on this PC.`);
      else if (widget.state === 'old-worker') notes.push(`This chat runs on ${pc}, and its worker needs updating before files on this PC are used for a widget: nothing in ${widget.dir} here is read. Until then a widget is what its calls carry: widget_open with html, manifest and fixtures, and values pushed with widget_set_data.`);
      else if (WIDGET_READS.has(name)) notes.push(`This chat runs on ${pc}: there is no ${widget.dir} on this PC${Array.isArray(result.removedWithPc) && result.removedWithPc.length ? ' any more' : ' yet'}, so the widget is what its calls carried (html, manifest, fixtures) and what the server made. Files written there are brought to the server at the next widget_open, widget_get or widget_render.`);
      if (kinds.some((k) => k === 'file' || k === 'sqlite' || k === 'command')) notes.push('A source of kind file, sqlite or command reads the SERVER\'s project folder and runs there, between calls too: data that is only on this PC is not seen. Push it with widget_set_data instead.');
      if (name === 'widget_rollback' && widget.state !== 'old-worker' && !globalWidget) notes.push(`Rolled back on the server. If ${widget.dir} on this PC still holds the newer files, they are brought up again at the next widget_open, widget_get or widget_render: rewrite or remove them first.`);
      // A file the chat removed from its folder on the PC is removed from the widget too: said, by name.
      if (Array.isArray(result.removedWithPc) && result.removedWithPc.length) notes.push(`Removed from the widget, because ${result.removedWithPc.length === 1 ? 'it is' : 'they are'} no longer in ${widget.dir} on this PC: ${result.removedWithPc.slice(0, 20).join(', ')}.`);
      // Where its files are, as the chat has them.
      if (typeof result.sourceDir === 'string' && (widget.state === 'old-worker' || isAbsolute(result.sourceDir))) delete result.sourceDir;
      if (notes.length && !Array.isArray(result.content)) result.onPc = notes;
      else if (notes.length) result.content = [...result.content, { type: 'text', text: notes.join(' ') }];
    }
    return result;
  }

  // ── Changes coming back ──

  function worktreeOf(c) {
    return join(WORKTREES, slug(c.project) || 'project', c.chat + lifeTag(c));
  }
  /**
   * A chat whose folder on the PC was removed by a cleanup and made again is
   * in a later life there (c.life: 2, 3, ...). Each life has its own place on
   * this server (worktree, branch, or folder beside a project without git),
   * since "exactly the PC's state" of a folder that began anew would
   * otherwise replace what the earlier one brought back.
   */
  function lifeTag(c) { return c.life > 1 ? `-${c.life}` : ''; }
  const branchOf = (c) => pullBranch(c.workerName, c.chat) + lifeTag(c);
  /** What the chat is told when its folder was removed and is made again. */
  function remadeText(prev, pcName) {
    const day = String(prev.folderRemovedAt || '').slice(0, 10);
    const before = prev.branch ? ` What was brought back before is on branch ${prev.branch}.`
      : (prev.worktree ? ` What was brought back before is in ${prev.worktree}.` : '');
    return `This chat's folder on ${pcName} was removed${day ? ` (${day})` : ''}, so it has been made again from the project as it is now.${before}`;
  }

  // A PC that drops and comes back within pullGraceMs does not fail a pull:
  // it is asked again (a new req, so pieces of the cut-off try are ignored).
  const backWaiters = new Map();   // worker id -> Set<(back: boolean) => void>
  /** Resolves true when the PC is (back) online, false after `ms`. */
  function waitBack(workerId, ms) {
    return new Promise((resolve) => {
      if (worker(workerId)?.online) { resolve(true); return; }
      let set = backWaiters.get(workerId);
      if (!set) backWaiters.set(workerId, (set = new Set()));
      const fn = (back) => {
        clearTimeout(t); set.delete(fn);
        if (!set.size && backWaiters.get(workerId) === set) backWaiters.delete(workerId);
        resolve(back);
      };
      const t = setTimeout(() => fn(false), Math.max(0, ms));
      t.unref?.();
      set.add(fn);
    });
  }
  function wakeBack(workerId, back) {
    for (const fn of [...(backWaiters.get(workerId) || [])]) fn(back);
  }

  const mins = (ms) => (ms >= 60_000 ? `${Math.round(ms / 60_000)} minute${Math.round(ms / 60_000) === 1 ? '' : 's'}` : `${Math.round(ms / 1000)} seconds`);

  /**
   * Ask the PC for the chat's work since `base` and wait for it, through
   * short drops: a PC that goes away mid-transfer and is back within
   * pullGraceMs is asked again (up to pullTries). `have`: commits this
   * server has, so the PC's bundle holds only what is missing here.
   * Resolves { ok, head, bundle: path|'', patch: Buffer, files: path|'', removed } (temp files: the caller removes).
   */
  async function requestPull(c, base, have, { waitOffline = true, filter = null, run = null } = {}) {
    let tries = 0, last = '';
    for (;;) {
      if (run && run.cancelled) return { ok: false, cancelled: true, error: 'Cancelled.' };
      if (!worker(c.workerId)?.online) {
        if (!waitOffline && !tries) return { ok: false, offline: true, error: `${c.workerName} is offline.` };
        // Cancel does not wait for a PC that may never come back.
        const back = await new Promise((res) => {
          let over = false;
          const fin = (v) => { if (over) return; over = true; if (run) run.stop = null; res(v); };
          if (run) run.stop = () => fin(false);
          waitBack(c.workerId, pullGraceMs).then(fin);
        });
        if (run && run.cancelled) return { ok: false, cancelled: true, error: 'Cancelled.' };
        if (!back) {
          return { ok: false, offline: true, transfer: true, tries, error: last
            ? `${c.workerName} disconnected while sending the work (${tries} ${tries === 1 ? 'try' : 'tries'}) and did not come back within ${mins(pullGraceMs)}.`
            : `${c.workerName} is offline and did not come back within ${mins(pullGraceMs)}.` };
        }
      }
      tries++;
      const r = await pullOnce(c, base, have, filter, run);
      if (r.cancelled) return r;
      if (r.ok || !r.dropped) return { ...r, tries, transfer: !r.ok && !!r.transfer };
      last = r.error;
      // Still shown online (the link is closing): a moment before asking again.
      if (worker(c.workerId)?.online) await new Promise((res) => { const t = setTimeout(res, 500); t.unref?.(); });
      log(`[workers] pull ${c.chat} from ${c.workerName}: ${r.error} (try ${tries} of ${pullTries})`);
      if (tries >= pullTries) {
        return { ok: false, transfer: true, tries, error: `${c.workerName} disconnected while sending the work, ${tries} times in a row.` };
      }
    }
  }

  /** Can this PC's worker preview a pull, leave files behind, and be stopped? */
  const canPreview = (workerId) => (worker(workerId)?.caps || []).includes(CAP_PULL_PREVIEW);

  /**
   * One try: chat.pull and its answer. A drop resolves { ok: false, dropped: true }.
   * `filter` ({ leave, take, caches }): what stays on the PC (a worker with
   * the cap; an older one sends everything). `run`: the "bring back" this is
   * for, told how far it is, and able to call it off.
   */
  function pullOnce(c, base, have, filter = null, run = null) {
    return new Promise((resolve) => {
      const req = 'p' + randomBytes(6).toString('hex');
      const p = {
        req, chat: c.chat, workerId: c.workerId, resolve, head: '', removed: [],
        bundleFile: pullTmp(c.chat, `${req}.bundle`), bundleSeq: 0, bundleDone: false, bundleBytes: 0,
        filesFile: pullTmp(c.chat, `${req}.tar`), filesSeq: 0,
        patchFile: pullTmp(c.chat, `${req}.patch`), patchSeq: 0,
        timer: null, received: 0, total: 0, count: -1, run,
      };
      // Quiet for this long (no piece arriving): the PC is not sending. A big
      // transfer that keeps arriving is never cut off by it.
      p.touch = () => {
        clearTimeout(p.timer);
        p.timer = setTimeout(() => done(p, { ok: false, transfer: true, error: `${c.workerName} stopped sending the chat's work (nothing for ${mins(pullQuietMs)}).` }), pullQuietMs);
        p.timer.unref?.();
      };
      p.touch();
      // Pieces of an earlier pull of this chat that a killed server left: gone before this one's are made.
      sweepPullTmp(c.chat);
      pulls.set(req, p);
      if (run) {
        // A new try starts from nothing; Cancel reaches this one.
        run.received = 0;
        run.stop = () => {
          sendTo(c.workerId, { type: 'chat.pullCancel', chat: c.chat, req });
          done(p, { ok: false, cancelled: true, error: 'Cancelled.' });
        };
      }
      const leaving = filter && canPreview(c.workerId)
        ? { leave: filter.leave || [], take: filter.take || [], leaveCaches: filter.caches !== false }
        : {};
      // chunks: the PC may send its uncommitted work (chat.patch) in numbered
      // pieces like the bundle; an older worker ignores it and sends one.
      if (!sendTo(c.workerId, { type: 'chat.pull', chat: c.chat, req, base: base || c.base || '', have: have || [], chunks: true, ...leaving })) {
        done(p, { ok: false, dropped: true, error: `Could not reach ${c.workerName}.` });
      }
    });
  }
  function done(p, r) {
    if (!pulls.has(p.req)) return;
    pulls.delete(p.req);
    clearTimeout(p.timer);
    if (p.run) p.run.stop = null;
    if (!r.ok) { for (const f of [p.bundleFile, p.filesFile]) { try { unlinkSync(f); } catch { /* none */ } } }
    // No commits came (the PC sends one empty bundle piece): the empty file is not handed on, so it goes here.
    else if (!p.bundleBytes) { try { unlinkSync(p.bundleFile); } catch { /* none */ } }
    try { unlinkSync(p.patchFile); } catch { /* none */ }
    // What arrived, for whoever says what was brought back.
    p.resolve(r.ok ? { ...r, received: p.received, count: p.count } : r);
  }
  function onPullPiece(w, m) {
    const p = pulls.get(String(m.req || ''));
    if (!p || p.workerId !== w.id || p.chat !== m.chat) return;
    p.touch();
    const b = typeof m.b64 === 'string' ? Buffer.from(m.b64, 'base64') : Buffer.alloc(0);
    // How far it is: what has arrived, of what the PC says is coming (a newer worker says).
    p.received += b.length;
    if (typeof m.total === 'number' && m.total >= 0) p.total = m.total;
    if (typeof m.count === 'number' && m.count >= 0) p.count = m.count;
    if (p.run) pullMoved(p.run, { received: p.received, total: p.total, files: p.count });
    // Whoever heard that may have called it off there and then: nothing more is kept of it.
    if (!pulls.has(p.req)) return;
    if (m.type === 'chat.bundle') {
      if (m.seq !== p.bundleSeq) return;
      p.bundleSeq++;
      try { writeFileSync(p.bundleFile, b, { flag: p.bundleSeq === 1 ? 'w' : 'a' }); } catch (err) { done(p, { ok: false, error: `Could not keep the bundle: ${err.message}` }); return; }
      p.bundleBytes += b.length;
      if (m.last) { p.bundleDone = true; p.head = str(m.head, 64); }
      return;
    }
    // A pull that failed on the PC says so on its patch (git) or its last files chunk (copy).
    if ((m.type === 'chat.patch' || (m.type === 'chat.files' && m.last)) && m.error) { done(p, { ok: false, error: `${worker(p.workerId)?.name || 'The PC'}: ${str(m.error, 400)}` }); return; }
    if (m.type === 'chat.patch') {
      let patch = b;
      if (typeof m.seq === 'number') {
        // In pieces (a newer worker, asked with chunks): kept until the last.
        if (m.seq !== p.patchSeq) return;
        p.patchSeq++;
        try { writeFileSync(p.patchFile, b, { flag: p.patchSeq === 1 ? 'w' : 'a' }); } catch (err) { done(p, { ok: false, error: `Could not keep the patch: ${err.message}` }); return; }
        if (!m.last) return;
        try { patch = readFileSync(p.patchFile); } catch (err) { done(p, { ok: false, error: `Could not read the patch: ${err.message}` }); return; }
      }
      done(p, { ok: true, kind: 'git', req: p.req, head: p.head, bundle: p.bundleBytes ? p.bundleFile : '', patch });
      return;
    }
    if (m.type === 'chat.files') {
      if (m.seq !== p.filesSeq) return;
      p.filesSeq++;
      try { writeFileSync(p.filesFile, b, { flag: p.filesSeq === 1 ? 'w' : 'a' }); } catch (err) { done(p, { ok: false, error: `Could not keep the files: ${err.message}` }); return; }
      if (m.last) done(p, { ok: true, kind: 'files', req: p.req, files: p.filesFile, removed: Array.isArray(m.removed) ? m.removed.map(String).slice(0, 100_000) : [] });
      return;
    }
    if (m.type === 'chat.pullError' || m.error) done(p, { ok: false, error: str(m.error, 400) || 'The PC could not send the chat\'s work.' });
  }

  /** Commits this server has that the PC's bundle need not carry (the PC uses those it knows). */
  async function havesFor(c, opts) {
    const out = [];
    const add = (sha) => { const x = String(sha || '').trim(); if (/^[0-9a-f]{40}$/.test(x) && !out.includes(x)) out.push(x); };
    add(opts.base); add(c.base);
    if (!c.repoRoot || !existsSync(c.repoRoot)) return out;
    const wt = opts.intoWorktree || worktreeOf(c);
    if (existsSync(wt)) add((await git(['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'], wt)).out);
    add((await git(['rev-parse', '--verify', '--quiet', `refs/crundi-pc/${c.chat}^{commit}`], c.repoRoot)).out);
    const known = [];
    for (const sha of out.slice(0, 16)) if ((await git(['cat-file', '-e', `${sha}^{commit}`], c.repoRoot)).ok) known.push(sha);
    return known;
  }

  /** Where the chat's work is on the PC (worker/src/chats.rs prepare_chat), for an error that says so. */
  function whereOnPc(c) {
    const w = worker(c.workerId);
    const wd = String(w?.info?.workDir || '').replace(/[\\/]+$/, '');
    const s = w?.info?.os === 'windows' ? '\\' : '/';
    const folder = c.source === 'copy' ? `${c.project || 'project'}@copy-${c.chat}` : `${c.project || 'project'}@${c.chat}`;
    const dir = wd ? `${wd}${s}${folder}` : `the folder ${folder} in its work folder`;
    const pc = c.workerName || 'the PC';
    if (c.source !== 'git') return `Nothing is lost: the work is still on ${pc} in ${dir}. Try again once ${pc} stays connected.`;
    return `Nothing is lost: the work is still on ${pc} in ${dir} (commits on branch pc/${c.chat}, plus its uncommitted changes). `
      + `Try again once ${pc} stays connected; if it keeps failing, commit and push it from that PC (git -C "${dir}" push origin HEAD:refs/heads/pc/${c.chat}) and fetch that branch here.`;
  }

  /** The ref in a bundle that is at `head` (or its only one). */
  async function bundleRef(file, head, cwd) {
    const r = await git(['bundle', 'list-heads', file], cwd);
    const lines = r.out.split(/\r?\n/).map(l => l.trim().split(/\s+/)).filter(x => x.length >= 2);
    const hit = lines.find(([sha]) => head && sha === head) || lines[0];
    return hit ? { sha: hit[0], ref: hit[1] } : null;
  }

  /** No file there, or a file with nothing in it. */
  function emptyFile(file) {
    try { return statSync(file).size === 0; } catch { return true; }
  }

  /** Remove `removed` (paths relative to root) inside root only. */
  function removeInside(root, removed) {
    const top = resolvePath(root) + sep;
    for (const rel of removed || []) {
      const abs = resolvePath(root, String(rel));
      if (!abs.startsWith(top)) continue;
      try { rmSync(abs, { force: true }); } catch { /* gone */ }
    }
  }

  async function applyPatch(wt, patch, chat) {
    if (!patch || !patch.length) return { ok: true };
    const pf = pullTmp(chat, `apply-${randomBytes(4).toString('hex')}.patch`);
    writeFileSync(pf, patch);
    try {
      let r = await git(['apply', '--binary', '--whitespace=nowarn', pf], wt);
      if (!r.ok) r = await git(['apply', '--binary', '--3way', '--whitespace=nowarn', pf], wt);
      return r.ok ? { ok: true } : { ok: false, error: `The PC's uncommitted work did not apply: ${r.err.slice(0, 300)}` };
    } finally { try { unlinkSync(pf); } catch { /* gone */ } }
  }

  /**
   * The PC's folder as git sees it (its head plus its uncommitted work), as a
   * tree in this repository, made with an index of its own so no worktree is
   * touched. '' when it cannot be made: the caller goes on without it.
   */
  async function treeOf(wt, head, patch, chat) {
    const id = randomBytes(4).toString('hex');
    const idx = pullTmp(chat, `tree-${id}.index`), pf = pullTmp(chat, `tree-${id}.patch`);
    const env = { GIT_INDEX_FILE: resolvePath(idx) };
    try {
      if (!(await run('git', ['read-tree', head], wt, env)).ok) return '';
      if (patch && patch.length) {
        writeFileSync(pf, patch);
        if (!(await run('git', ['apply', '--cached', '--binary', '--whitespace=nowarn', resolvePath(pf)], wt, env)).ok) return '';
      }
      const t = await run('git', ['write-tree'], wt, env);
      return t.ok ? t.out.trim() : '';
    } finally { for (const f of [idx, `${idx}.lock`, pf]) { try { unlinkSync(f); } catch { /* none */ } } }
  }

  /** What changed on the PC between two of its trees, onto `wt`. All of it, or none of it. */
  async function applySince(wt, from, to, chat) {
    const pf = pullTmp(chat, `since-${randomBytes(4).toString('hex')}.patch`);
    const clean = !(await git(['status', '--porcelain'], wt)).out.trim();
    try {
      const d = await run('git', ['diff', '--binary', '--full-index', `--output=${resolvePath(pf)}`, from, to], wt);
      if (!d.ok) return { ok: false, error: `Could not read what changed on the PC: ${d.err.slice(0, 300)}` };
      let r = await git(['apply', '--binary', '--whitespace=nowarn', pf], wt);
      if (!r.ok) {
        r = await git(['apply', '--binary', '--3way', '--whitespace=nowarn', pf], wt);
        // It stops half way with conflict markers in the files: not work to keep.
        if (!r.ok && clean) { await git(['reset', '-q', '--hard'], wt); await git(['clean', '-fdq'], wt); }
      }
      return r.ok ? { ok: true } : { ok: false, error: `What changed on the PC since its work was last brought back did not apply: ${r.err.slice(0, 300)}` };
    } finally { try { unlinkSync(pf); } catch { /* gone */ } }
  }

  /** Our own worktree for a chat, on its branch from base (made the first time). */
  async function ensureWorktree(c, wt, branch, base) {
    if (existsSync(join(wt, '.git'))) return { ok: true };
    mkdirSync(dirname(wt), { recursive: true });
    const has = (await git(['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], c.repoRoot)).ok;
    const r = has ? await git(['worktree', 'add', '-f', wt, branch], c.repoRoot) : await git(['worktree', 'add', '-b', branch, wt, base], c.repoRoot);
    return r.ok ? { ok: true } : { ok: false, error: `Could not make the worktree: ${r.err.slice(0, 300)}` };
  }

  /**
   * Apply what the PC sent. Own worktree (default): it becomes exactly the
   * PC's state (branch reset to the PC's head, its uncommitted work applied
   * on top, uncommitted). Into a given worktree (a factory run's): the PC's
   * commits are fetched onto `branch` (fast-forward, else merged) and its
   * uncommitted work applied, uncommitted. `brought` (into a given worktree
   * only): the PC's tree when its work was last put in place here. Then only
   * what changed on the PC since is applied, never the same work twice. The
   * answer's `tree` is what to give as `brought` next time.
   */
  async function apply(c, got, { base, intoWorktree = '', branch = '', brought = '' }) {
    const own = !intoWorktree;
    const wt = intoWorktree || worktreeOf(c);
    const br = branch || branchOf(c);
    const b = base || c.base;
    if (!c.repoRoot) {
      // A project without git: the files go beside it, never into it.
      if (got.kind !== 'files') return { ok: false, error: 'This project has no git repository to bring commits into.' };
      const dir = intoWorktree || join(c.cwd, '.crundi', 'pc-changes', c.chat + lifeTag(c));
      // Nothing changed on the PC: it sends no tar at all (one empty piece).
      // That is "nothing to bring back", not files to refuse, and no reason
      // to make the folder.
      if (emptyFile(got.files) && !(got.removed || []).length) {
        try { unlinkSync(got.files); } catch { /* gone */ }
        return { ok: true, nothing: true, head: '', worktree: existsSync(dir) ? dir : '', branch: '' };
      }
      mkdirSync(dir, { recursive: true });
      if (!emptyFile(got.files)) {
        const why = await unsafeTar(got.files);
        if (why) { try { unlinkSync(got.files); } catch { /* gone */ } return { ok: false, error: `Refused the PC's files: ${why}.` }; }
        const x = await run('tar', ['-xf', got.files, '--no-same-owner', '-C', dir], dir);
        if (!x.ok) { try { unlinkSync(got.files); } catch { /* gone */ } return { ok: false, error: `Could not unpack the PC's files: ${x.err.slice(0, 300)}` }; }
      }
      try { unlinkSync(got.files); } catch { /* gone */ }
      // removed.txt: the files the PC removed, when it removed any. None this
      // time: no file (an empty one says nothing), and an old one goes, since
      // the folder shows the PC's work as it is now.
      const removedList = join(dir, 'removed.txt');
      if ((got.removed || []).length) writeFileSync(removedList, got.removed.join('\n') + '\n');
      else { try { unlinkSync(removedList); } catch { /* none */ } }
      return { ok: true, head: '', worktree: dir, branch: '' };
    }
    if (own) {
      const e = await ensureWorktree(c, wt, br, b);
      if (!e.ok) return e;
    } else if (!existsSync(wt)) return { ok: false, error: `No worktree at ${wt}` };
    try {
      if (got.kind === 'files') {
        if (own) { await git(['reset', '-q', '--hard', b], wt); await git(['clean', '-fdq'], wt); }
        const none = emptyFile(got.files);
        if (!none) {
          const why = await unsafeTar(got.files);
          if (why) return { ok: false, error: `Refused the PC's files: ${why}.` };
          const x = await run('tar', ['-xf', got.files, '--no-same-owner', '-C', wt], wt);
          if (!x.ok) return { ok: false, error: `Could not unpack the PC's files: ${x.err.slice(0, 300)}` };
        }
        removeInside(wt, got.removed);
        return { ok: true, nothing: none && !(got.removed || []).length, head: (await git(['rev-parse', 'HEAD'], wt)).out.trim(), worktree: wt, branch: br };
      }
      let head = got.head || b;
      if (got.bundle) {
        const ref = await bundleRef(got.bundle, got.head, wt);
        if (!ref) return { ok: false, error: 'The PC\'s bundle has no branch in it.' };
        const f = await git(['fetch', '-q', got.bundle, `${ref.ref}:refs/crundi-pc/${c.chat}`, '--force'], wt);
        if (!f.ok) return { ok: false, error: `Could not fetch the PC's commits: ${f.err.slice(0, 300)}` };
        head = got.head || ref.sha;
      }
      if (!(await git(['cat-file', '-e', `${head}^{commit}`], wt)).ok) return { ok: false, error: `The PC's head ${head.slice(0, 12)} is not here.` };
      const tree = own ? '' : await treeOf(wt, head, got.patch, c.chat);
      const since = !own && tree && /^[0-9a-f]{40,64}$/.test(brought) && (await git(['cat-file', '-e', `${brought}^{tree}`], wt)).ok;
      if (own) {
        // Ours alone: exactly the PC's state.
        const cur = (await git(['rev-parse', '--abbrev-ref', 'HEAD'], wt)).out.trim();
        if (cur !== br) { const co = await git(['checkout', '-q', '-B', br], wt); if (!co.ok) return { ok: false, error: co.err.slice(0, 300) }; }
        await git(['reset', '-q', '--hard', head], wt);
        await git(['clean', '-fdq'], wt);
      } else {
        const cur = (await git(['rev-parse', '--abbrev-ref', 'HEAD'], wt)).out.trim();
        if (cur !== br) {
          const exists = (await git(['rev-parse', '--verify', '--quiet', `refs/heads/${br}`], wt)).ok;
          const co = exists ? await git(['checkout', '-q', br], wt) : await git(['checkout', '-q', '-b', br, b], wt);
          if (!co.ok) return { ok: false, error: `Could not switch to ${br}: ${co.err.slice(0, 300)}` };
        }
        if (since) {
          if (tree === brought) return { ok: true, nothing: true, head, tree, worktree: wt, branch: br };
          const sa = await applySince(wt, brought, tree, c.chat);
          return sa.ok ? { ok: true, nothing: false, head, tree, worktree: wt, branch: br } : sa;
        }
        if (head !== b || !(await git(['merge-base', '--is-ancestor', head, 'HEAD'], wt)).ok) {
          let m = await git(['merge', '-q', '--ff-only', head], wt);
          if (!m.ok) {
            m = await git(['-c', 'user.name=Crundi', '-c', 'user.email=crundi@localhost', 'merge', '-q', '--no-edit', head], wt);
            if (!m.ok) { await git(['merge', '--abort'], wt); return { ok: false, error: `The PC's commits do not merge onto ${br}: ${m.err.slice(0, 300)}` }; }
          }
        }
      }
      const pa = await applyPatch(wt, got.patch, c.chat);
      if (!pa.ok) return pa;
      return { ok: true, nothing: !got.bundle && !(got.patch && got.patch.length), head, ...(tree ? { tree } : {}), worktree: wt, branch: br };
    } finally {
      for (const f of [got.bundle, got.files]) { if (f) { try { unlinkSync(f); } catch { /* gone */ } } }
    }
  }

  // ── What stays on the PC ──
  //
  // A pull into the chat's own place (not a factory run's worktree) leaves on
  // the PC the cache folders (the worker knows which: worker/src/bring.rs)
  // and whatever the person unticked for this chat the last time they chose
  // (kept in the chat's record as pullChoice { leave, take }; `take` is the
  // caches they asked for anyway). A factory run needs all of the work and
  // is never filtered.
  const choiceOf = (c) => ({ leave: pullPaths(c.pullChoice && c.pullChoice.leave), take: pullPaths(c.pullChoice && c.pullChoice.take) });
  const defaultFilter = (c) => ({ ...choiceOf(c), caches: true });

  // What the PC last said a pull would bring, by chat: for the figures of
  // what came and what stayed ("Left on <PC>: 2 files, 141 MB").
  const previews = new Map();   // chat -> { at, rows, commits, more }
  const PREVIEW_KEEP_MS = 30 * 60 * 1000;

  /** Where a chat's work lands on this server: its review branch, or a folder beside a project without git. */
  function destinationOf(c) {
    if (!c.repoRoot) return { kind: 'folder', path: join(c.cwd, '.crundi', 'pc-changes', c.chat + lifeTag(c)), rel: `.crundi/pc-changes/${c.chat}${lifeTag(c)}/`, project: c.project };
    return { kind: 'branch', branch: branchOf(c), path: worktreeOf(c), project: c.project };
  }

  const previewWaits = new Map();   // req -> { chat, workerId, resolve, timer }
  function onPreview(w, m) {
    const x = previewWaits.get(String(m.req || ''));
    if (!x || x.workerId !== w.id || x.chat !== m.chat) return;
    previewWaits.delete(m.req); clearTimeout(x.timer);
    x.resolve(m);
  }

  /**
   * What "bring changes back" would bring, before anything is sent:
   * { ok, preview } with the files (each with its size, marked when large or
   * a cache, and ticked as the person last chose), the commits as one figure,
   * the totals, and where it would land. A worker without the cap cannot say:
   * preview.supported is false, with the reason.
   */
  async function previewPull(chatId) {
    const c = chats.get(String(chatId || ''));
    if (!c) return { ok: false, status: 404, error: 'That chat does not run on a PC.' };
    const pc = c.workerName;
    const baseView = { pc, source: c.source, destination: destinationOf(c), choice: choiceOf(c), largeBytes: PULL_LARGE_BYTES };
    if (!worker(c.workerId)?.online || c.offline) return { ok: false, offline: true, error: `${pc} is offline.` };
    if (!canPreview(c.workerId)) {
      return { ok: true, preview: { ...baseView, supported: false, reason: `The PC app on ${pc} needs an update to show what would come back and let you choose. You can still bring everything back.` } };
    }
    const have = await havesFor(c, {}).catch(() => []);
    const m = await new Promise((resolve) => {
      const req = 'v' + randomBytes(6).toString('hex');
      const timer = setTimeout(() => { previewWaits.delete(req); resolve({ error: `${pc} did not answer within ${mins(pullPreviewMs)}.` }); }, pullPreviewMs);
      timer.unref?.();
      previewWaits.set(req, { chat: c.chat, workerId: c.workerId, resolve, timer });
      if (!sendTo(c.workerId, { type: 'chat.pull', chat: c.chat, req, base: c.base || '', have, chunks: true, preview: true })) {
        clearTimeout(timer); previewWaits.delete(req); resolve({ error: `Could not reach ${pc}.` });
      }
    });
    if (m.error) return { ok: false, error: `${pc}: ${str(m.error, 400)}` };
    const choice = choiceOf(c);
    const rows = (Array.isArray(m.rows) ? m.rows : []).slice(0, 2000).map((r) => {
      const row = {
        path: str(r && r.path, 1024), size: Math.max(0, Number(r && r.size) || 0),
        status: ['added', 'changed', 'removed'].includes(r && r.status) ? r.status : 'changed',
        ...(r && r.dir ? { dir: true, files: Math.max(0, Number(r.files) || 0) } : {}),
        ...(r && r.cache ? { cache: true } : {}),
      };
      if (row.size >= PULL_LARGE_BYTES && !row.cache) row.large = true;
      row.ticked = !pullLeaves(choice, row);
      return row;
    }).filter(r => r.path);
    const commits = m.commits && typeof m.commits === 'object' && Number(m.commits.count) > 0
      ? { count: Number(m.commits.count), bytes: typeof m.commits.bytes === 'number' ? m.commits.bytes : null } : null;
    const more = m.more && typeof m.more === 'object' ? { files: Number(m.more.files) || 0, bytes: Number(m.more.bytes) || 0 } : null;
    previews.set(c.chat, { at: now(), rows, commits, more });
    return {
      ok: true,
      preview: {
        ...baseView, supported: true, rows, commits, more,
        total: { files: Math.max(0, Number(m.files) || 0), bytes: Math.max(0, Number(m.bytes) || 0) },
        nothing: !rows.length && !commits && !more,
      },
    };
  }

  /** What a pull with this filter brings and leaves, by the last preview: { files, bytes } each, or null when unknown. */
  function tallyOf(c, filter) {
    const pv = previews.get(c.chat);
    if (!pv || now() - pv.at > PREVIEW_KEEP_MS) return { brought: null, left: null };
    const brought = { files: 0, bytes: 0 }, left = { files: 0, bytes: 0 };
    for (const r of pv.rows) {
      const n = r.dir ? r.files : 1;
      const into = filter && pullLeaves(filter, r) ? left : (r.status === 'removed' ? null : brought);
      if (into) { into.files += n; into.bytes += r.size; }
    }
    if (pv.more) { brought.files += pv.more.files; brought.bytes += pv.more.bytes; }
    return { brought, left };
  }

  // ── A "bring back" someone started: how it is going, and how the last one ended ──
  //
  // Start answers at once. The transfer goes on here, says how far it is
  // (onPull: to every page and app of the owner), and its result is kept so
  // that a client whose request or connection dropped ASKS how it went
  // instead of calling it a failure. One per chat at a time: a second start
  // joins the one that is running.
  const runs = new Map();   // chat -> run

  function runView(run) {
    return {
      id: run.id, chat: run.chat, pc: run.pc, state: run.state,
      startedAt: run.startedAt, endedAt: run.endedAt || null,
      receivedBytes: run.received, totalBytes: run.total, files: run.files,
      // Until everything has arrived. Once it is being put in place it is seen through.
      canCancel: run.state === 'running',
      result: run.result || null,
    };
  }
  function tellPull(run) {
    try { onPull(run.chat, runView(run)); } catch (err) { log(`[workers] pull event: ${err.message}`); }
  }
  /** A piece arrived: say so, but not for every one. */
  function pullMoved(run, { received, total, files }) {
    run.received = received;
    if (total > 0) run.total = total;
    if (files >= 0) run.files = files;
    if (run.state !== 'running' || now() - run.toldAt < pullProgressMs) return;
    run.toldAt = now();
    tellPull(run);
  }

  /** How a chat's "bring back" is going, or how the last one ended. */
  function pullStatus(chatId) {
    const c = chats.get(String(chatId || ''));
    if (!c) return { ok: false, status: 404, error: 'That chat does not run on a PC.' };
    const run = runs.get(c.chat);
    if (run) return { ok: true, pull: runView(run) };
    // None started from a screen since the server started: what the last automatic one did.
    return { ok: true, pull: { id: '', chat: c.chat, pc: c.workerName, state: 'idle', startedAt: null, endedAt: (c.lastPull && c.lastPull.at) || null, receivedBytes: 0, totalBytes: 0, files: -1, canCancel: false, result: null, last: c.lastPull || null } };
  }

  /**
   * Start bringing a chat's work back. Answers at once with the run; its
   * progress and its end come through onPull, and pullStatus answers for them.
   * body: { leave: [paths], take: [paths] } (what the person unticked, and the
   * caches they ticked; remembered for the chat), or { all: true } for
   * everything (a worker that cannot preview). Neither: as last chosen.
   */
  function startPull(chatId, body = {}) {
    const c = chats.get(String(chatId || ''));
    if (!c) return { ok: false, status: 404, error: 'That chat does not run on a PC.' };
    const cur = runs.get(c.chat);
    if (cur && (cur.state === 'running' || cur.state === 'applying')) return { ok: true, joined: true, pull: runView(cur) };
    if (!worker(c.workerId)?.online || c.offline) return { ok: false, offline: true, error: `${c.workerName} is offline.` };
    let filter = null;
    if (canPreview(c.workerId) && !body.all) {
      if (Array.isArray(body.leave) || Array.isArray(body.take)) {
        // What was chosen before for files that were not on the list this
        // time stays chosen; for what was on it, the new ticks are the choice.
        const pv = previews.get(c.chat);
        const shown = pv ? pv.rows.map(r => r.path) : [];
        const old = choiceOf(c);
        const keep = (list) => list.filter(p => !shown.some(x => pathCovers(p, x) || pathCovers(x, p)));
        const arr = (v) => (Array.isArray(v) ? v : []);
        c.pullChoice = { leave: pullPaths([...arr(body.leave), ...keep(old.leave)]), take: pullPaths([...arr(body.take), ...keep(old.take)]) };
        save();
      }
      filter = defaultFilter(c);
    }
    const run = {
      id: 'u' + randomBytes(6).toString('hex'), chat: c.chat, pc: c.workerName, state: 'running',
      startedAt: iso(), endedAt: '', received: 0, total: 0, files: -1, toldAt: 0,
      cancelled: false, stop: null, result: null,
    };
    runs.set(c.chat, run);
    // Kept for as long as the chat is; the oldest that ended go first.
    if (runs.size > 200) { for (const [id, x] of runs) { if (runs.size <= 200) break; if (x.endedAt) runs.delete(id); } }
    tellPull(run);
    changed();
    pull(c.chat, { waitOffline: false, filter, unfiltered: !filter, run }).then((r) => {
      if (r.cancelled) { endCancelled(run); return; }
      run.endedAt = iso();
      if (r.ok) {
        run.state = 'done';
        run.result = pullResult(c, r);
      } else {
        run.state = 'failed';
        run.result = { ok: false, error: r.error || 'Could not bring the changes back.', text: r.error || 'Could not bring the changes back.' };
      }
      tellPull(run);
      changed();
    });
    return { ok: true, pull: runView(run) };
  }
  /** A run that was called off: said once, whoever notices first (Cancel itself, or the pull winding up). */
  function endCancelled(run) {
    if (run.state === 'cancelled') return;
    run.state = 'cancelled';
    run.endedAt = iso();
    run.result = { ok: false, cancelled: true, text: `Cancelled. Nothing was changed on the server; the work is still on ${run.pc}.` };
    tellPull(run);
    changed();
  }

  /** Call off a pull that is still arriving. Nothing has been put in place yet, so nothing changes here. */
  function cancelPull(chatId) {
    const c = chats.get(String(chatId || ''));
    if (!c) return { ok: false, status: 404, error: 'That chat does not run on a PC.' };
    const run = runs.get(c.chat);
    if (!run || run.state !== 'running') return { ok: false, error: run && run.state === 'applying' ? 'It has all arrived and is being put in place; it can no longer be cancelled.' : 'Nothing is being brought back for this chat.', pull: run ? runView(run) : null };
    run.cancelled = true;
    if (run.stop) run.stop();
    // Nothing of it is kept from here on: the answer already says cancelled.
    endCancelled(run);
    return { ok: true, pull: runView(run) };
  }

  /** What a pull that worked did, in words and in figures: where it went, what came, what stayed. */
  function pullResult(c, r) {
    const dest = destinationOf(c);
    const where = dest.kind === 'branch' ? `branch ${r.branch || dest.branch}` : dest.rel;
    const t = r.tally || { brought: null, left: null };
    const files = typeof r.count === 'number' && r.count >= 0 ? r.count : (t.brought ? t.brought.files : -1);
    const commits = r.commits || 0;
    // The files' own sizes when the PC said them (what the preview showed), else what arrived.
    const bytes = t.brought && !commits ? t.brought.bytes : Math.max(0, Number(r.received) || 0);
    let text;
    if (r.nothing) text = `Nothing to bring back from ${c.workerName}.`;
    else {
      const what = [commits ? `${commits} commit${commits === 1 ? '' : 's'}` : '', files > 0 ? filesText(files) : '', sizeText(bytes)].filter(Boolean).join(', ');
      text = `Brought back ${what}, to ${where}.`;
    }
    const left = t.left && t.left.files > 0 ? t.left : null;
    return {
      ok: true, nothing: !!r.nothing, text,
      files, bytes, commits,
      left, // (Only removals left: files, no size to speak of.)
      leftText: left ? `Left on ${c.workerName}: ${filesText(left.files)}${left.bytes > 0 ? `, ${sizeText(left.bytes)}` : ''}.` : '',
      // Where to look: the folder (a worktree of the review branch, or the folder beside a project without git).
      destination: { ...dest, branch: dest.kind === 'branch' ? (r.branch || dest.branch) : '', path: r.worktree || dest.path },
    };
  }

  const pulling = new Map();   // chat -> Promise (one pull at a time per chat)
  /**
   * Bring a chat's work back. opts: { base, intoWorktree, branch } (phase 5:
   * a factory run's worktree, everything, never filtered) or none (its own
   * place: caches and what the person unticked for this chat stay on the PC).
   * `filter` / `unfiltered` say otherwise for one pull; `run` is the "bring
   * back" it is for (told how far it is, may call it off).
   */
  function pull(chatId, opts = {}) {
    const c = chats.get(String(chatId || ''));
    if (!c) return Promise.resolve({ ok: false, error: 'That chat does not run on a PC.' });
    const prev = pulling.get(c.chat) || Promise.resolve();
    const p = prev.catch(() => {}).then(async () => {
      const run = opts.run || null;
      const filter = opts.intoWorktree || opts.unfiltered ? null : (opts.filter || defaultFilter(c));
      const have = await havesFor(c, opts).catch(() => []);
      const got = await requestPull(c, opts.base, have, { waitOffline: opts.waitOffline !== false, filter, run });
      // Called off: nothing arrived to stay, nothing was put in place, and it is no failure.
      if (got.cancelled) return { ok: false, cancelled: true, error: 'Cancelled.' };
      if (!got.ok) {
        // A transfer that never made it: say where the work is and what to do.
        const r = got.transfer ? { ...got, error: `${got.error} ${whereOnPc(c)}` } : got;
        if (!opts.intoWorktree) { c.lastPull = { at: iso(), ok: false, head: '', error: r.error || '' }; save(); changed(); }
        return r;
      }
      // It is all here: from now on it is seen through (Cancel is no longer offered).
      if (run) { run.state = 'applying'; run.received = got.received || run.received; tellPull(run); }
      const tally = canPreview(c.workerId) ? tallyOf(c, filter) : { brought: null, left: null };
      const pv = previews.get(c.chat);
      let r;
      try { r = await apply(c, got, opts); } catch (err) { r = { ok: false, error: err.message }; }
      // It is in place here (the chat's own worktree or folder, or a run's):
      // the PC is told, and only then notes that state of its folder as
      // brought back (worker cap "storage"). A pull that was sent but could
      // not be put in place, was called off, or was lost on the way is
      // never acknowledged, so the PC goes on saying the work is only there.
      if (r.ok && got.req && (worker(c.workerId)?.caps || []).includes('storage')) sendTo(c.workerId, { type: 'chat.pulled', chat: c.chat, req: got.req });
      if (r.ok) r = { ...r, received: got.received || 0, count: typeof got.count === 'number' ? got.count : -1, tally, commits: got.bundle && pv && pv.commits ? pv.commits.count : 0 };
      if (!opts.intoWorktree) {
        c.lastPull = { at: iso(), ok: !!r.ok, head: r.head || '', error: r.error || '', ...(r.ok && r.nothing ? { nothing: true } : {}) };
        if (r.ok && (!r.nothing || r.worktree)) { c.branch = r.branch || ''; c.worktree = r.worktree || ''; }
        save(); changed();
      }
      return r;
    });
    pulling.set(c.chat, p);
    p.finally(() => { if (pulling.get(c.chat) === p) pulling.delete(c.chat); });
    return p;
  }

  // ── Bringing a live chat's folder on the PC up to a new commit, in place ──
  // A chat keeps its folder (and its build caches) for its whole life; a
  // factory step that reuses it must first see what others committed since.
  // The caller brings the chat's own work back first (pullChat): the PC may
  // then reset its folder to the new commit (keeping a stash as a backup).
  const syncs = new Map();     // req -> { chat, workerId, resolve, timer }
  async function syncChat(chatId, { cwd = '' } = {}) {
    const c = chats.get(String(chatId || ''));
    if (!c) return { ok: false, error: 'That chat does not run on a PC.' };
    if (c.source !== 'git') return { ok: false, unsupported: true, error: 'Only a git chat can be brought up to a new commit.' };
    const w = worker(c.workerId);
    if (!w || !w.online || c.offline) return { ok: false, offline: true, error: `${c.workerName} is offline.` };
    if (!(w.caps || []).includes('chat-sync')) return { ok: false, unsupported: true, error: `${c.workerName} runs an older worker that cannot bring a chat's folder up to date. Update the PC app.` };
    const src = await sourceOf(cwd || c.cwd);
    if (src.source !== 'git' || !src.git) return { ok: false, unsupported: true, error: 'The server folder is not a git checkout with a remote.' };
    c.git = src.git;   // what chat.need serves while the PC catches up
    return new Promise((resolve) => {
      const req = 's' + randomBytes(6).toString('hex');
      const timer = setTimeout(() => { syncs.delete(req); resolve({ ok: false, error: `${c.workerName} did not bring the chat's folder up to date in time.` }); }, PULL_TIMEOUT_MS);
      timer.unref?.();
      syncs.set(req, { chat: c.chat, workerId: c.workerId, timer, resolve: (r) => {
        if (r.ok) { c.base = src.base; save(); changed(); }
        resolve(r);
      } });
      if (!sendTo(c.workerId, { type: 'chat.sync', chat: c.chat, req, git: src.git })) { clearTimeout(timer); syncs.delete(req); resolve({ ok: false, error: `Could not reach ${c.workerName}.` }); }
    });
  }
  function onSynced(w, m) {
    const x = syncs.get(String(m.req || ''));
    if (!x || x.workerId !== w.id || x.chat !== m.chat) return;
    syncs.delete(m.req); clearTimeout(x.timer);
    x.resolve(m.ok ? { ok: true, head: str(m.head, 64), ffwd: !!m.ffwd, stashed: !!m.stashed } : { ok: false, error: str(m.error, 600) || 'The PC could not bring the folder up to date.' });
  }

  /** claude-ui's onTurnEnd: a chat on a PC brings its work back (never a factory chat: the run pulls). */
  function onTurnEnd(chatId) {
    const c = chats.get(String(chatId || ''));
    if (c && keepTitle(c)) save();
    if (!c || c.factory || !live.has(c.chat) || c.offline) return;
    // Caches and what the person unticked stay on the PC (defaultFilter); nothing to bring is not worth a line.
    pull(c.chat).then((r) => { if (!r.ok && !r.cancelled) log(`[workers] bring back ${c.chat}: ${r.error}`); });
  }

  // ── The link ──

  // A worker resends an unanswered mcp.list / mcp.call after a reconnect
  // with the same req: answered again from here, a tool never run twice.
  const mcpSeen = new Map();   // `${worker}:${req}` -> { at, answer: Promise<msg> }
  function mcpOnce(w, req, make) {
    const k = `${w.id}:${req}`;
    let e = mcpSeen.get(k);
    if (!e) {
      e = { at: now(), answer: Promise.resolve().then(make) };
      mcpSeen.set(k, e);
      if (mcpSeen.size > 1000) { const cut = now() - 3600e3; for (const [x, v] of mcpSeen) if (v.at < cut || mcpSeen.size > 1000) mcpSeen.delete(x); else break; }
    }
    e.answer.then((msg) => sendTo(w.id, msg));
  }
  function onMessage(w, m) {
    if (m.type === 'mcp.list' || m.type === 'mcp.call') {
      const c = chats.get(String(m.chat || ''));
      const req = str(m.req, 80);
      const mine = c && c.workerId === w.id && live.has(c.chat);
      if (m.type === 'mcp.list') { mcpOnce(w, req, () => ({ type: 'mcp.tools', req, tools: mine ? toolsFor(c) : [] })); return; }
      if (!mine) { sendTo(w.id, { type: 'mcp.result', req, result: { ok: false, error: 'That chat is not running on this PC.' } }); return; }
      // The same call again (the link dropped while a file for it was on its
      // way): the tool is not run twice, and the file carries on from the
      // byte the server has.
      const waiting = uploads.get(`${w.id}:${req}`);
      const giving = gives.get(`${w.id}:${req}`);
      mcpOnce(w, req, () => callTool(c, m.tool, m.args, { req }).then((result) => ({ type: 'mcp.result', req, result }), (err) => ({ type: 'mcp.result', req, result: { ok: false, error: err.message } })));
      if (waiting) waiting.ask();
      // ...and a file on its way TO the PC is offered again: it says from which byte.
      if (giving) giving.offer();
      return;
    }
    if (m.type === 'mcp.file') { onPcFile(w, m); return; }
    if (m.type === 'mcp.take' || m.type === 'mcp.kept' || m.type === 'mcp.got') { onPcGive(w, m); return; }
    if (m.type === 'chat.bundle' || m.type === 'chat.patch' || m.type === 'chat.files' || m.type === 'chat.pullError') { if (m.req) onPullPiece(w, m); return; }
    if (m.type === 'chat.synced') { onSynced(w, m); return; }
    if (m.type === 'chat.preview') { onPreview(w, m); return; }
    const c = chats.get(String(m.chat || m.job || ''));
    if (!c || c.workerId !== w.id) return;
    switch (m.type) {
      case 'chat.started': {
        if (c.state === 'ended') { sendTo(w.id, { type: 'chat.kill', chat: c.chat, signal: 'SIGTERM' }); return; }
        c.state = 'running'; c.startedAt = c.startedAt || iso();
        c.pid = typeof m.pid === 'number' ? m.pid : null;
        const l = live.get(c.chat); if (l) l.proc.pid = c.pid ?? undefined;
        // Made again after a cleanup removed its folder: said once, in the chat.
        if (c.remade) { const text = c.remade; delete c.remade; if (l) { try { l.proc.emit('info', text); } catch { /* a listener */ } } }
        flush(c); sendSize(c); save(); changed();
        return;
      }
      case 'chat.refused': ended(c, -1, null, str(m.error, 600) || 'The PC refused the chat.'); return;
      // Something the PC says about the chat that is not an error ("the PC did
      // not have that conversation; starting fresh"): shown, nothing else.
      case 'chat.notice': {
        const text = str(m.text, 600).trim();
        if (!text) return;
        c.notice = text;
        const l = live.get(c.chat);
        if (l) { try { l.proc.emit('notice', text); } catch { /* a listener */ } }
        save(); changed();
        return;
      }
      case 'chat.out': onOut(c, m); return;
      case 'chat.exit': ended(c, typeof m.code === 'number' ? m.code : null, str(m.signal, 20) || null, m.unknown ? `${c.workerName} no longer had this chat.` : m.error ? str(m.error, 600) : ''); return;
      case 'chat.need': case 'job.need': if (m.kind === 'bundle' && c.git) serve(c, 'bundle', m, m.type.startsWith('job') ? 'job' : 'chat'); return;
      case 'chat.manifest': case 'job.manifest': serve(c, 'copy', m.files && typeof m.files === 'object' ? m.files : {}, m.type.startsWith('job') ? 'job' : 'chat'); return;
      default: return;
    }
  }

  /** Is this a chat's message in job words (its folder being prepared)? */
  const isChatId = (id) => chats.has(String(id || ''));

  /** A PC (re)connected: carry its chats on from where the server stopped. */
  function onHello(w, list) {
    const there = new Map();
    for (const x of Array.isArray(list) ? list : []) if (x && typeof x.chat === 'string') there.set(x.chat, x);
    for (const [id, x] of there) {
      const c = chats.get(id);
      if (!c || c.workerId !== w.id || !live.has(id)) {
        // Not a chat this server is running (it was closed meanwhile, or the
        // server restarted): stop it rather than leave it running there.
        if (x.running !== false) sendTo(w.id, { type: 'chat.kill', chat: id, signal: 'SIGTERM' });
        continue;
      }
      const l = live.get(id);
      if (l.lostTimer) { clearTimeout(l.lostTimer); l.lostTimer = null; }
      c.offline = false;
      if (c.state === 'starting') { c.state = 'running'; c.startedAt = c.startedAt || iso(); }
      sendTo(w.id, { type: 'chat.attach', chat: id, from: c.outBytes });
      flush(c);
      l.sentSize = '';   // the PC may have missed a resize while it was away
      sendSize(c);
    }
    for (const c of chats.values()) {
      if (c.workerId !== w.id || !live.has(c.chat) || there.has(c.chat)) continue;
      if (c.offline) ended(c, null, null, `${c.workerName} no longer had this chat when it came back.`);
    }
    // Pulls cut off by its drop ask again now.
    wakeBack(w.id, true);
    save(); changed();
  }

  /** A PC's link dropped: its chats carry on there; ended if it stays away. */
  function onDrop(workerId) {
    for (const c of chats.values()) {
      if (c.workerId !== workerId || !live.has(c.chat)) continue;
      c.offline = true;
      const l = live.get(c.chat);
      if (l.lostTimer) clearTimeout(l.lostTimer);
      l.lostTimer = setTimeout(() => ended(c, null, null, `${c.workerName} was away for more than 30 minutes; the chat is shown as ended.`), LOST_AFTER_MS);
      l.lostTimer.unref?.();
    }
    // A pull in flight is asked again when the PC is back (requestPull waits for it).
    for (const p of [...pulls.values()]) if (p.workerId === workerId) done(p, { ok: false, dropped: true, error: 'The PC disconnected.' });
    for (const [req, x] of [...syncs]) if (x.workerId === workerId) { syncs.delete(req); clearTimeout(x.timer); x.resolve({ ok: false, offline: true, error: 'The PC disconnected.' }); }
    changed();
  }

  /** What the UI shows for a chat on a PC. */
  function status(where, chatId) {
    const workerId = String(where || '').replace(/^worker:/, '');
    const w = worker(workerId);
    const c = chatId ? chats.get(chatId) : null;
    return {
      name: (w && w.name) || (c && c.workerName) || workerId,
      online: !!(w && w.online) && !(c && c.offline),
      branch: (c && c.branch) || '', worktree: (c && c.worktree) || '',
      lastPull: (c && c.lastPull) || null, source: (c && c.source) || '',
      notice: (c && c.notice) || '',
      // A "bring back" is under way: a client that opens the chat now asks how far it is.
      pulling: !!(c && runs.get(c.chat) && ['running', 'applying'].includes(runs.get(c.chat).state)),
    };
  }

  function view(chatId) {
    const c = chats.get(String(chatId || ''));
    if (!c) return null;
    return {
      chat: c.chat, worker: c.workerName, workerId: c.workerId, project: c.project, source: c.source, base: c.base,
      state: c.state, running: live.has(c.chat), offline: !!c.offline, factory: !!c.factory, terminal: !!c.pty, notice: c.notice || '',
      branch: c.branch || '', worktree: c.worktree || '', lastPull: c.lastPull || null, error: c.error || '',
      endedAt: c.endedAt || null,
      // Its folder on the PC was removed by a cleanup (worker storage): a resume makes it again there.
      ...(c.folderRemovedAt ? { folderRemovedAt: c.folderRemovedAt } : {}),
      // Its title when its screen was last open (kept for a chat that is over).
      ...(c.title ? { title: c.title } : {}),
    };
  }
  /** A cleanup removed this chat's folder on its PC: said on its record, until it is started there again. */
  function folderRemoved(chatId, at) {
    const c = chats.get(String(chatId || ''));
    if (!c) return false;
    // A chat that is live has its folder (it was started again after the
    // removal this is about): never marked.
    if (live.has(c.chat)) return false;
    c.folderRemovedAt = at || iso();
    forgetGiven(c.chat);
    save(); changed();
    return true;
  }
  /**
   * A full storage report of a PC says which chats have a folder there.
   * A chat on record for that PC that is over, did run there, and has no
   * folder any more gets the mark (a cleanup whose answer was lost, or a
   * folder removed by hand on the PC); one that is marked and has a folder
   * loses it. `since`: when the scan behind the report was asked for. A
   * chat that started after that may have got its folder after the PC had
   * listed what it has, so its absence from this report says nothing.
   * A chat that never got as far as running there may still have left a
   * folder (it was prepared, and claude did not start): present, it is like
   * any other; absent, its record says so (noFolderAt), which is not "a
   * cleanup removed it", only "nothing to keep this record for" (see
   * holdsFolder).
   * Returns the chats whose record changed.
   */
  function reconcileFolders(workerId, present, since = '') {
    const has = present instanceof Set ? present : new Set(present || []);
    const changedIds = [];
    for (const c of chats.values()) {
      if (c.workerId !== workerId || live.has(c.chat) || c.state !== 'ended') continue;
      if (has.has(c.chat)) {
        if (c.folderRemovedAt) { delete c.folderRemovedAt; changedIds.push(c.chat); }
        if (c.noFolderAt) { delete c.noFolderAt; changedIds.push(c.chat); }
      } else if (!c.folderRemovedAt && c.startedAt && c.source !== 'none' && !(since && c.startedAt > since)) {
        c.folderRemovedAt = iso(); changedIds.push(c.chat); forgetGiven(c.chat);
      } else if (!c.startedAt && !c.noFolderAt && !(since && (c.endedAt || c.createdAt || '') > since)) {
        c.noFolderAt = iso(); changedIds.push(c.chat);
      }
    }
    if (changedIds.length) { save(); changed(); }
    return changedIds;
  }
  const list = ({ workerId } = {}) => [...chats.values()].filter(c => !workerId || c.workerId === workerId).slice(-50).reverse().map(c => view(c.chat));
  /** Every chat on record (of one PC): `list` shows the newest 50 only. */
  const all = ({ workerId } = {}) => [...chats.values()].filter(c => !workerId || c.workerId === workerId).map(c => view(c.chat));
  /** Is a pull of that chat under way (asked of the PC, arriving, or being put in place)? */
  const pullRunning = (chatId) => pulling.has(String(chatId || ''));

  /**
   * Why a chat on a PC ended, when it ended with a reason (the PC refused it,
   * its folder could not be prepared, the PC lost it): { reason, started,
   * worker }, or null for a chat that is running, unknown, or simply ended.
   * `started` is false when claude never ran there. A factory run puts this in
   * its escalation, in place of "session ended unexpectedly".
   */
  function endOf(chatId) {
    const c = chats.get(String(chatId || ''));
    if (!c || c.state !== 'ended' || !c.error) return null;
    return { reason: c.error, started: !!c.startedAt, worker: c.workerName || '' };
  }

  /**
   * Claude in Terminal mode on a PC (claude-terminals.js): the same chat
   * underneath (folder, MCP through the worker, attach after a drop, pull
   * back), in a pseudo-terminal there. Returns what node-pty returns, as far
   * as claude-terminals uses it: onData, onExit, write, resize, kill, pid.
   */
  async function launchPty(where, { args = [], env = {}, cwd = '', chatId, project = '', resumeSessionId = '', cols = 120, rows = 30, command = '' } = {}) {
    const proc = await launch(where, { args, env, cwd, chatId, project, resumeSessionId, pty: { cols, rows }, command: command === 'shell' ? 'shell' : '' });
    const c = chats.get(chatId);
    const dataCbs = [], exitCbs = [], noticeCbs = [];
    const dec = new StringDecoder('utf8');
    const out = (text) => { if (text) for (const cb of dataCbs) { try { cb(text); } catch { /* a listener */ } } };
    proc.stdout.on('data', (b) => out(dec.write(Buffer.isBuffer(b) ? b : Buffer.from(String(b)))));
    // The server's own lines (why it ended, a dropped message) on the screen too.
    proc.stderr.on('data', (b) => out(String(b).replace(/\r?\n/g, '\r\n')));
    proc.on('notice', (text) => { for (const cb of noticeCbs) { try { cb(text); } catch { /* a listener */ } } });
    proc.on('exit', (code, signal) => {
      out(dec.end());
      for (const cb of exitCbs) { try { cb({ exitCode: code ?? (signal ? 1 : 0), signal: signal || undefined }); } catch { /* a listener */ } }
    });
    return {
      get pid() { return proc.pid; },
      onData: (cb) => { if (typeof cb === 'function') dataCbs.push(cb); },
      onExit: (cb) => { if (typeof cb === 'function') exitCbs.push(cb); },
      onNotice: (cb) => { if (typeof cb === 'function') noticeCbs.push(cb); },
      write: (data) => { if (data != null && data !== '') input(c, Buffer.from(String(data), 'utf8')); },
      resize: (cols2, rows2) => { resize(c, cols2, rows2); },
      kill: (sig) => { kill(c, sig || 'SIGTERM'); },
      remote: true,
    };
  }

  function dispose() {
    for (const l of live.values()) if (l.lostTimer) clearTimeout(l.lostTimer);
    for (const p of [...pulls.values()]) done(p, { ok: false, error: 'The server is stopping.' });
    for (const [req, x] of [...previewWaits]) { clearTimeout(x.timer); previewWaits.delete(req); x.resolve({ error: 'The server is stopping.' }); }
    for (const id of [...backWaiters.keys()]) wakeBack(id, false);
    if (saveTimer) {
      clearTimeout(saveTimer); saveTimer = null;
      try { writeFileSync(FILE, JSON.stringify({ chats: [...chats.values()] }, null, 1)); } catch { /* fine */ }
    }
  }

  return {
    launch, launchPty, offer, refusal, onMessage, onHello, onDrop, onTurnEnd, isChatId,
    pull, pullChat: (chatId, opts = {}) => pull(chatId, opts || {}), syncChat,
    previewPull, startPull, pullStatus, cancelPull,
    status, view, list, all, endOf, dispose, live: (id) => live.has(id), folderRemoved, reconcileFolders, pullRunning,
  };
}
