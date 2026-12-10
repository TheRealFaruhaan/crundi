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
import { mkdirSync, writeFileSync, readFileSync, renameSync, existsSync, unlinkSync, rmSync, openSync, writeSync, closeSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve as resolvePath, sep, dirname, basename } from 'node:path';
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

function run(cmd, args, cwd) {
  return new Promise((resolve) => {
    execFile(cmd, args, { cwd, maxBuffer: 16 * 1024 * 1024, timeout: 300_000, windowsHide: true }, (err, stdout, stderr) => {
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

  let saveTimer = null;
  function save() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      try {
        const all = [...chats.values()];
        if (all.length > KEEP_CHATS) for (const c of all.slice(0, all.length - KEEP_CHATS)) if (!live.has(c.chat)) chats.delete(c.chat);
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
    const relCwd = relative(resolvePath(top), resolvePath(cwd)).split(sep).join('/');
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

  function toolsFor(c) {
    return listedTools({ inChat: true, inFactory: !!c.factory })
      // Checked where the files are: on the PC, they are not here.
      .filter(t => t.name !== 'syntax_check');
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
        if (m.error) { finish({ ok: false, error: pcFileProblem(c, u, m, limit) }); return; }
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
      result = await postJson(new URL('/api/mcp/call', url).href, { tool: name, args: a }, { 'X-Api-Key': key });
      // A tool that names its input in an error names the copy it was given,
      // a place on this server the chat on the PC has never heard of. Say
      // the file as the PC knows it.
      if (result && !result.ok && typeof result.error === 'string' && copies.length) {
        let e = result.error;
        for (const cp of copies) e = e.split(cp.local).join(cp.where).split(cp.slot + sep).join('').split(cp.slot).join(cp.where);
        result.error = e;
      }
      return result;
    } finally {
      if (slots.length) {
        const ok = !!(result && result.ok);
        // What the tool copied for itself, or did not take at all, goes now.
        // A copy show_file refers to stays with the chat's media; one a
        // half-hour link points at goes a little after the link.
        if (!ok || plan.keep === 'call') for (const sl of slots) media.dropPcFile(sl);
        else if (plan.keep === 'link') { const t = setTimeout(() => { for (const sl of slots) media.dropPcFile(sl); }, pcLinkKeepMs); t.unref?.(); }
        try { media.prunePcFiles(c.chat); } catch { /* next time */ }
      }
    }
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
   * uncommitted work applied, uncommitted.
   */

  async function apply(c, got, { base, intoWorktree = '', branch = '' }) {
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
      return { ok: true, nothing: !got.bundle && !(got.patch && got.patch.length), head, worktree: wt, branch: br };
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
      mcpOnce(w, req, () => callTool(c, m.tool, m.args, { req }).then((result) => ({ type: 'mcp.result', req, result }), (err) => ({ type: 'mcp.result', req, result: { ok: false, error: err.message } })));
      if (waiting) waiting.ask();
      return;
    }
    if (m.type === 'mcp.file') { onPcFile(w, m); return; }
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
   * Returns the chats whose record changed.
   */
  function reconcileFolders(workerId, present, since = '') {
    const has = present instanceof Set ? present : new Set(present || []);
    const changedIds = [];
    for (const c of chats.values()) {
      if (c.workerId !== workerId || live.has(c.chat) || c.state !== 'ended') continue;
      if (has.has(c.chat)) {
        if (c.folderRemovedAt) { delete c.folderRemovedAt; changedIds.push(c.chat); }
      } else if (!c.folderRemovedAt && c.startedAt && c.source !== 'none' && !(since && c.startedAt > since)) {
        c.folderRemovedAt = iso(); changedIds.push(c.chat);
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
