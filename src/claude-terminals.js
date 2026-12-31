/**
 * claude-terminals.js — Claude Code CLI PTY manager for Crundi.
 *
 * Spawns interactive `claude` CLI sessions via node-pty, one per project.
 * Manages lifecycle, output buffering, WebSocket streaming, and
 * idle-prompt detection for Telegram notifications.
 */

import { createRequire } from 'module';
import { EventEmitter } from 'events';
import {
  existsSync, writeFileSync, readFileSync, mkdirSync, readdirSync,
  statSync, lstatSync, openSync, readSync, closeSync,
} from 'fs';
import { join, dirname, resolve as resolvePath } from 'path';
import { homedir } from 'os';
import { fileURLToPath } from 'url';
import { getProject } from './project-store.js';
import { systemPromptArgs } from './system-prompt.js';
import { attributionArgs, attributionFor } from './attribution.js';
import { config } from './config.js';
import { claimSession, releaseSession, isSessionClaimed } from './claude-sessions.js';
import { titlesFromChat } from './chat-autotitle.js';
import { TITLE_BY_PERSON, TITLE_BY_AUTO, titleByOf, titleHeld, heldTitleError, isLaunchTitle, chatIconStore, cleanChatIcon } from './chat-title.js';
import { chatTitleStore } from './chat-title-store.js';
import { chatDefaults, normalMode } from './chat-defaults.js';

/**
 * The title Claude Code's interactive screen gives itself, from the window
 * title it sets (OSC 0 or 2) as the session goes: a spinner glyph, then its
 * own session title ("✳ Package.json name field"). '' when the text is not
 * one: its default "Claude Code", or nothing left once the glyph is gone.
 */
export function claudeWindowTitle(osc) {
  const t = String(osc || '').replace(/^[^\p{L}\p{N}]+/u, '').replace(/\s+/g, ' ').trim();
  if (!t || /^claude( code)?$/i.test(t)) return '';
  return t.slice(0, 120);
}

/** Every window title set in a chunk of terminal output, in order. */
export function windowTitlesIn(data) {
  const out = [];
  const re = /\x1b\][02];([^\x07\x1b]*)(?:\x07|\x1b\\)/g;
  let m;
  while ((m = re.exec(String(data || '')))) out.push(m[1]);
  return out;
}

const __dirname = dirname(fileURLToPath(import.meta.url));

const require = createRequire(import.meta.url);
let pty;
try { pty = require('node-pty'); }
catch (err) { console.warn('[claude-terminals] node-pty unavailable:', err?.message || err); }

const MAX_SCROLLBACK = 100_000;    // characters of scrollback per terminal
const isWin = process.platform === 'win32';

/**
 * Quote one token for `bash -c`. Bare words are left alone so the command still
 * reads like something a person would type; anything else is single-quoted,
 * which is the only POSIX quoting with no escapes active inside it — an
 * embedded quote closes the run, appends an escaped one, and reopens.
 */
export function shQuote(tok) {
  const s = String(tok);
  return /^[A-Za-z0-9_@%+=:,./-]+$/.test(s) ? s : "'" + s.replace(/'/g, "'\\''") + "'";
}

/**
 * Comprehensive ANSI/VT escape code stripping.
 * Handles CSI, OSC (BEL and ST terminated), DCS, single-char escapes, and control chars.
 */
export function stripAnsi(str) {
  return str
    .replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, '')              // CSI sequences
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')   // OSC sequences (BEL or ST)
    .replace(/\x1bP[^\x1b]*\x1b\\/g, '')                  // DCS sequences
    .replace(/\x1b[()][A-Z0-9]/g, '')                     // Character set selection
    .replace(/\x1b[>=<MNOP78]/g, '')                       // Mode/cursor escapes
    .replace(/\r/g, '')                                    // Carriage returns
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '');   // Control chars (keep \n \t)
}

/**
 * Write .mcp.json into a project directory so Claude Code auto-discovers
 * the Crundi MCP server.
 */
export function writeMcpConfig(projectPath, apiUrl, apiKey, projectAlias) {
  // A dev instance must not repoint a real project's MCP server at its
  // throwaway port and key — the file outlives the run and would leave Claude
  // Code talking to nothing. See the matching guard in index.js.
  if (process.env.CRUNDI_DEV === '1') return;
  const mcpFile = join(projectPath, '.mcp.json');
  const mcpStdioPath = resolvePath(join(__dirname, 'mcp-stdio.js'));

  const mcpConfig = {
    mcpServers: {
      crundi: {
        command: 'node',
        args: [mcpStdioPath],
        env: {
          CRUNDI_API_URL: apiUrl,
          CRUNDI_API_KEY: apiKey,
          CRUNDI_PROJECT: projectAlias,
        },
      },
    },
  };

  // Merge with existing .mcp.json if present
  let existing = {};
  if (existsSync(mcpFile)) {
    try { existing = JSON.parse(readFileSync(mcpFile, 'utf-8')); } catch { /* ignore */ }
  }

  const merged = {
    ...existing,
    mcpServers: {
      ...(existing.mcpServers || {}),
      ...mcpConfig.mcpServers,
    },
  };

  writeFileSync(mcpFile, JSON.stringify(merged, null, 2));
  ensureGitignore(projectPath);
  console.log(`[claude-terminals] Wrote .mcp.json in ${projectPath}`);
}

/**
 * Ensure .claude/settings.local.json carries Crundi's lifecycle hooks so the
 * server can track each terminal's agent state. The hook command is shared by
 * every Claude in this folder; it identifies its terminal via the per-terminal
 * CRUNDI_TERMINAL_ID env var (injected at spawn). Existing user hooks are kept;
 * any stale Crundi hook entries are refreshed (path may change across updates).
 */
export function writeHooksConfig(projectPath) {
  const dir = join(projectPath, '.claude');
  const file = join(dir, 'settings.local.json');
  // Forward slashes work on Windows node and avoid backslash escaping in JSON.
  const hookPath = resolvePath(join(__dirname, 'claude-hook.js')).replace(/\\/g, '/');
  const cmd = (state) => 'node "' + hookPath + '" ' + state;

  let cfg = {};
  if (existsSync(file)) { try { cfg = JSON.parse(readFileSync(file, 'utf-8')) || {}; } catch { cfg = {}; } }
  const hooks = cfg.hooks || {};
  const ensure = (event, state, matcher) => {
    // Drop any prior Crundi hook for this event, keep the user's others.
    let groups = (hooks[event] || []).map(g => ({
      ...g, hooks: (g.hooks || []).filter(h => !(h && typeof h.command === 'string' && h.command.includes('claude-hook.js'))),
    })).filter(g => (g.hooks || []).length);
    const entry = { hooks: [{ type: 'command', command: cmd(state) }] };
    if (matcher != null) entry.matcher = matcher;
    hooks[event] = [...groups, entry];
  };
  ensure('UserPromptSubmit', 'working');
  ensure('PreToolUse', 'working', '*');
  ensure('Notification', 'needs-input');
  ensure('Stop', 'idle');
  cfg.hooks = hooks;

  try {
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    writeFileSync(file, JSON.stringify(cfg, null, 2));
  } catch { /* non-fatal */ }
  // Out of git's sight, also on a dev Crundi, which writes no .mcp.json (writeMcpConfig returns first) and so never
  // reached ensureGitignore: the file showed as a change, and Remove asked for force (review F4).
  try { ensureGitignore(projectPath); } catch { /* non-fatal */ }
}

/** The repository's common git folder for a working copy at or above `projectPath` (main or linked), or ''. */
function commonGitDir(projectPath) {
  let at = resolvePath(projectPath);
  for (let i = 0; i < 64; i++) {
    const dotGit = join(at, '.git');
    let st = null;
    try { st = lstatSync(dotGit); } catch { /* none here */ }
    if (st && st.isDirectory()) return dotGit;
    if (st && st.isFile()) {
      try {
        const m = readFileSync(dotGit, 'utf-8').match(/^gitdir:\s*(.+?)\s*$/m);
        const gitDir = m ? resolvePath(at, m[1]) : '';
        const common = gitDir && existsSync(join(gitDir, 'commondir')) ? resolvePath(gitDir, readFileSync(join(gitDir, 'commondir'), 'utf-8').trim()) : '';
        return common && existsSync(common) ? common : '';
      } catch { return ''; }
    }
    const up = dirname(at);
    if (up === at) return '';
    at = up;
  }
  return '';
}

/** Crundi's names into `<common>/info/exclude`. True when they are all there now; false when it cannot be written. */
function excludeLocally(common, wanted) {
  if (!common) return false;
  const ex = join(common, 'info', 'exclude');
  try {
    try { if (lstatSync(ex).isSymbolicLink()) return false; } catch { /* not there yet */ }
    const had = existsSync(ex) ? readFileSync(ex, 'utf-8') : '';
    const lines = had.split(/\r?\n/).map(l => l.trim());
    const missing = wanted.filter(w => !lines.includes(w) && !lines.includes(w.replace(/\/$/, '')));
    if (!missing.length) return true;
    mkdirSync(join(common, 'info'), { recursive: true });
    writeFileSync(ex, had + (had && !had.endsWith('\n') ? '\n' : '') + '# Added by Crundi: local machine config, not for committing.\n' + missing.join('\n') + '\n');
    return true;
  } catch { return false; }
}

/**
 * Keep Crundi's local files (.mcp.json, the crundi_attachments folder, .claude/settings.local.json) out of git's
 * sight: in .gitignore if one exists and doesn't already list them, or in the repository's info/exclude (below).
 * @param {string} projectPath
 * @param {{ local?: boolean }} [o] local: only the repository's own info/exclude, never a tracked .gitignore. The
 *   default on a dev Crundi (review F4): a throwaway instance changes nothing in a real project's .gitignore, and
 *   still keeps its own files out of git's sight.
 * @returns {boolean} whether Crundi's names are out of git's sight now (false: nothing could be written)
 */
export function ensureGitignore(projectPath, { local = process.env.CRUNDI_DEV === '1' } = {}) {
  const gitignoreFile = join(projectPath, '.gitignore');
  const wanted = ['.mcp.json', 'crundi_attachments/', '.claude/settings.local.json'];
  // A linked worktree (its .git is a file): the repository's shared info/exclude, which git honours in every
  // worktree, rather than its tracked .gitignore, which would be a change of its own to list and commit
  // (docs/build/next-4.md A). The same three names the main checkout's .gitignore gets.
  let linked = false;
  try { linked = lstatSync(join(projectPath, '.git')).isFile(); } catch { /* not a linked worktree's top */ }
  // info/exclude is read from the repository's top, where a name with a slash in it is anchored: `**/` so a
  // project that is a sub-folder of its repository is covered too.
  if (linked || local) return excludeLocally(commonGitDir(projectPath), wanted.map((w) => (w.slice(0, -1).includes('/') ? '**/' + w : w)));
  try {
    // A .gitignore that is a link is left alone: writing through it would change a file
    // somewhere else (a collaborator's worktree is theirs to make links in).
    try { if (lstatSync(gitignoreFile).isSymbolicLink()) return false; } catch { /* not there */ }
    if (!existsSync(gitignoreFile)) {
      // No .gitignore at all used to mean "do nothing" — which left .mcp.json,
      // and the API KEY inside it, untracked and unignored in a git repo. One
      // `git add -A` and the key is in the history.
      //
      // Only for an actual repository: writing a .gitignore into a plain folder
      // that has nothing to do with git would be Crundi leaving litter in
      // somebody's directory for no benefit.
      if (!existsSync(join(projectPath, '.git'))) return false;
      writeFileSync(gitignoreFile,
        '# Added by Crundi: local machine config, not for committing.\n'
        + '# .mcp.json holds this machine\'s Crundi API key.\n'
        + wanted.join('\n') + '\n');
      console.log(`[claude-terminals] Created .gitignore in ${projectPath} (.mcp.json holds an API key)`);
      return true;
    }
    const content = readFileSync(gitignoreFile, 'utf-8');
    const lines = content.split('\n').map(l => l.trim());
    const missing = wanted.filter(w => !lines.includes(w) && !lines.includes(w.replace(/\/$/, '')));
    if (!missing.length) return true;
    const nl = content.endsWith('\n') ? '' : '\n';
    writeFileSync(gitignoreFile, content + nl + missing.join('\n') + '\n');
    return true;
  } catch { return false; }
}

/**
 * Check whether Claude Code has a prior conversation recorded for this
 * project path. Claude Code stores per-project session transcripts under
 * ~/.claude/projects/<encoded-path>/*.jsonl, where the path is encoded by
 * replacing every non-alphanumeric character with a dash
 * (e.g. C:\Projects\crundi → C--Projects-crundi).
 *
 * Passing `--continue` when no conversation exists makes the CLI exit
 * immediately with "No conversation found to continue", so we only add the
 * flag when at least one transcript is present.
 *
 * "Present" is not the same as "belongs to this project". The encoding is
 * lossy — every non-alphanumeric character becomes a dash — so C:\Projects\my
 * app, my-app and my_app all share ONE directory. A brand-new project whose
 * name collides with an older one therefore finds transcripts that are not
 * its own, we pass --continue, and the CLI (which matches on the recorded
 * cwd) exits 1 with the very error this check exists to prevent.
 *
 * So verify a transcript actually records THIS working directory.
 */

/** How much of a transcript to read when looking for its cwd. */
const CWD_PROBE_BYTES = 64 * 1024;

/**
 * Read the head of a .jsonl transcript and report the cwd it belongs to.
 * Returns null when the head carries no cwd at all (a transcript of nothing
 * but queue-operation/summary stubs), which is different from "belongs to
 * someone else" and is treated differently by the caller.
 */
function transcriptCwd(file) {
  let fd;
  try {
    fd = openSync(file, 'r');
    const buf = Buffer.alloc(CWD_PROBE_BYTES);
    const bytes = readSync(fd, buf, 0, CWD_PROBE_BYTES, 0);
    const text = buf.subarray(0, bytes).toString('utf8');
    // The final line is probably truncated by the fixed-size read; drop it.
    const lines = text.split('\n');
    if (bytes === CWD_PROBE_BYTES) lines.pop();
    for (const line of lines) {
      if (!line || line.indexOf('"cwd"') === -1) continue;
      try {
        const o = JSON.parse(line);
        if (o && typeof o.cwd === 'string' && o.cwd) return o.cwd;
      } catch { /* partial or non-JSON line */ }
    }
    return null;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) { try { closeSync(fd); } catch { /* ignore */ } }
  }
}

/**
 * The id of the newest transcript for this working directory — the conversation
 * `--continue` will attach to. Terminal mode never learns its session id from
 * the CLI (a PTY has no protocol channel to say so), so this is the only way to
 * know which conversation a terminal is about to claim.
 */
export function newestTranscriptId(projectPath) {
  try {
    const target = resolvePath(projectPath);
    const encoded = target.replace(/[^a-zA-Z0-9]/g, '-');
    const dir = join(homedir(), '.claude', 'projects', encoded);
    if (!existsSync(dir)) return '';
    const files = readdirSync(dir)
      .filter(f => f.endsWith('.jsonl'))
      .map((f) => {
        try { const st = statSync(join(dir, f)); return { f, mtime: st.mtimeMs, size: st.size }; }
        catch { return null; }
      })
      .filter(f => f && f.size > 0)
      .sort((a, b) => b.mtime - a.mtime);
    return files.length ? files[0].f.replace(/\.jsonl$/, '') : '';
  } catch { return ''; }
}

export function hasExistingConversation(projectPath) {
  try {
    const target = resolvePath(projectPath);
    const encoded = target.replace(/[^a-zA-Z0-9]/g, '-');
    const sessionDir = join(homedir(), '.claude', 'projects', encoded);
    if (!existsSync(sessionDir)) return false;

    const files = readdirSync(sessionDir)
      .filter(f => f.endsWith('.jsonl'))
      .map((f) => {
        const p = join(sessionDir, f);
        try { const st = statSync(p); return { p, mtime: st.mtimeMs, size: st.size }; }
        catch { return null; }
      })
      .filter(f => f && f.size > 0)
      .sort((a, b) => b.mtime - a.mtime)
      .slice(0, 8);                        // newest few — --continue takes the latest anyway
    if (!files.length) return false;

    const same = (a, b) => (isWin ? a.toLowerCase() === b.toLowerCase() : a === b);
    let sawAnyCwd = false;
    for (const f of files) {
      const cwd = transcriptCwd(f.p);
      if (cwd === null) continue;
      sawAnyCwd = true;
      if (same(resolvePath(cwd), target)) return true;
    }
    // Every transcript named a different directory → these are a colliding
    // project's, not ours. If none named one at all we cannot tell, so keep
    // the old optimistic answer rather than silently stop resuming.
    return !sawAnyCwd;
  } catch {
    return false;
  }
}

/**
 * Why --dangerously-skip-permissions cannot be used here, or '' when it can.
 *
 * Claude Code refuses that flag outright when running as root: it exits 1 with
 * "cannot be used with root/sudo privileges for security reasons" before doing
 * anything. Spawning anyway hands the user a terminal that is already dead, so
 * the launch is refused up front with something they can act on.
 *
 * IS_SANDBOX=1 is Claude Code's own escape hatch for containers, where root is
 * ordinary. We honour it rather than second-guessing it, but never set it.
 */
export function skipPermissionsBlocker() {
  if (process.platform === 'win32') return '';
  if (typeof process.getuid !== 'function' || process.getuid() !== 0) return '';
  if (process.env.IS_SANDBOX === '1') return '';
  return 'Claude Code refuses --dangerously-skip-permissions as root. '
    + 'Run Crundi as a normal user, or set IS_SANDBOX=1 if this really is a container.';
}

/** What Claude in a terminal on a PC is told about where it is. */
function remoteTerminalLayer() {
  return 'Where this terminal runs: on one of the owner\'s own PCs, a Crundi worker, not on the Crundi server. Your files, shell and commands are that PC\'s, in its copy of the project. '
    + 'The Crundi tools still work (they are run by the server for you). What you change here is brought back to the server when the owner asks for it ("Bring changes back"), '
    + 'into a branch of its own that the owner merges; the server\'s own checkout is never touched.';
}

/** How long a PC terminal's output may stop before it counts as idle (no hooks reach from a PC). */
const REMOTE_QUIET_MS = 4000;

/** 16-char hex id for a terminal (project-independent). */
function genTermId() {
  let s = '';
  for (let i = 0; i < 16; i++) s += Math.floor(Math.random() * 16).toString(16);
  return s;
}

/**
 * Create the Claude terminal manager.
 *
 * Terminals are keyed by a unique id (not project), so a single project can
 * host several concurrent Claude sessions. Each entry remembers its project
 * `alias`, a user-editable `title`, and an `order` (for drag reordering).
 *
 * @param {{ apiUrl?: string, apiKey?: string }} opts
 *   apiUrl/apiKey are passed to MCP stdio servers via .mcp.json env vars.
 */
export function createClaudeTerminals({ apiUrl: initApiUrl, apiKey: initApiKey, launchRemote: initLaunchRemote = null, remoteStatus: initRemoteStatus = null } = {}) {
  // id → { id, alias, title, order, proc, scrollback, emitter, cols, rows }
  const terminals = new Map();
  let apiUrl = initApiUrl;
  let apiKey = initApiKey;
  // Claude in a terminal on a worker PC (where: 'worker:<id>', the same seam
  // as claude-ui's chats): launchRemote(where, opts) starts it there and
  // returns a node-pty-like object (onData, onExit, write, resize, kill, pid;
  // src/workers-chats.js launchPty). remoteStatus(where, id) is what the pane
  // shows: { name, online, branch, worktree, notice }.
  let launchRemote = typeof initLaunchRemote === 'function' ? initLaunchRemote : null;
  let remoteStatus = typeof initRemoteStatus === 'function' ? initRemoteStatus : null;
  function pcOf(t) {
    if (!t.where) return null;
    let st = null;
    try { st = remoteStatus ? remoteStatus(t.where, t.id) : null; } catch { st = null; }
    // pulling: a "bring back" of this terminal's work is under way (as a chat's: claude-ui.js whereOf).
    return { where: t.where, name: (st && st.name) || t.where.slice(7), online: !!(st && st.online), branch: (st && st.branch) || '', worktree: (st && st.worktree) || '', pulling: !!(st && st.pulling) };
  }
  // A PC terminal's state, from its output alone (the hooks cannot reach this
  // server from a PC): output flowing is 'working', quiet a while is 'idle'.
  let remoteStateCb = null;
  // Told when a PC terminal's pane changes (a notice, its PC coming or going).
  let metaCb = null;

  /**
   * List all terminals, sorted by project then display order.
   * @returns {{ id, project, title, order, status }[]}
   */
  function list() {
    const result = [];
    for (const t of terminals.values()) {
      result.push({
        id: t.id,
        project: t.alias,
        title: t.title,
        longTitle: t.longTitle || '',
        // Who gave the title (chat-title.js): 'person', 'auto', 'unknown' or ''.
        titleBy: t.titleBy || '',
        // A plain shell has no Claude to name it: clients do not offer "Let Claude name it" there.
        shellOnly: !!(t.opts && t.opts.shellOnly),
        order: t.order,
        status: t.proc ? 'running' : 'exited',
        // The icon the person picked (capability 'chat-icons'), absent when none.
        ...(icons().get(t.id) ? { icon: icons().get(t.id) } : {}),
        // On a PC: where, and what the pane's bar shows (as a chat's pc).
        ...(t.where ? { where: t.where, pc: pcOf(t), notice: t.notice || '' } : {}),
      });
    }
    result.sort((a, b) => a.project === b.project ? (a.order - b.order) : a.project.localeCompare(b.project));
    return result;
  }

  const icons = () => chatIconStore(config.dataDir);
  /** POST /api/terminals/<id>/icon: the person's choice, or '' to clear it. */
  function setIcon(id, raw) {
    const t = terminals.get(id);
    if (!t) return { ok: false, status: 404, error: `No terminal "${id}"` };
    const c = cleanChatIcon(raw);
    if (!c.ok) return { ok: false, status: 400, error: c.error };
    icons().set(id, c.icon);
    try { metaCb?.(id); } catch { /* a view */ }
    return { ok: true, icon: c.icon };
  }

  /** All terminal entries belonging to a project alias. */
  function entriesForAlias(key) {
    return [...terminals.values()].filter(t => t.alias === key);
  }

  /**
   * Create a Claude Code terminal for a project. Multiple may coexist per
   * project; only the FIRST live terminal for a project resumes the prior
   * conversation (`--continue`), so additional terminals start fresh sessions
   * rather than fighting over the same transcript.
   */
  async function create(alias, {
    cols = 120, rows = 30, skipPermissions = false, shell: shellOnly = false, title,
    // Scheduler / agent extras:
    command: rawCommand = '',          // run an arbitrary command instead of `claude`
    prompt = '',                       // appended in double-quotes to the claude command
    sessionMode = null,                // 'continue' | 'new' | 'resume' (null = interactive default)
    resumeId = '',
    model = '',                        // --model <name> (e.g. opus); '' = omit
    effort = '',                       // --effort <level>; '' = omit
    permissionMode = '',               // --permission-mode; '' = the default for new chats, if set
    userLayers = true,                 // false for unattended runs: Crundi's layer only
    id: wantId = '',                   // a parked pane coming back keeps its id...
    order: wantOrder = null,           // ...and its order, so its layout slot holds
    // 'worker:<id>' runs Claude on that PC (owner only; the route checks);
    // '' (or 'server') here.
    where = '',
    // Who gave `title`, and its long form: a parked pane coming back says
    // (panes.js), so a title the person typed is still theirs. Not said
    // (undefined): nobody named it, unless the conversation it picks up has a
    // title on record (see `carried` below).
    titleBy: givenTitleBy, longTitle: givenLongTitle = '',
  } = {}) {
    const whereStr = String(where || '').trim();
    const remote = /^worker:[A-Za-z0-9_-]{1,40}$/.test(whereStr) ? whereStr : '';
    if (whereStr && whereStr !== 'server' && !remote) return { ok: false, error: `Unknown place to run a terminal: "${whereStr}"` };
    if (remote && rawCommand) return { ok: false, error: 'A command runs on a PC with worker_run, not in a terminal.' };
    if (remote && !launchRemote) return { ok: false, error: 'This server cannot run terminals on a PC.' };
    if (!pty && !remote) return { ok: false, error: 'node-pty is not available. Install it with: npm install node-pty' };
    if (skipPermissions && !shellOnly && !remote) {
      const blocked = skipPermissionsBlocker();
      if (blocked) return { ok: false, error: blocked };
    }

    const key = alias.toLowerCase();
    const project = getProject(key);
    if (!project) return { ok: false, error: `Project "${alias}" not found` };
    if (!existsSync(project.path)) return { ok: false, error: `Project path does not exist: ${project.path}` };

    // Write .mcp.json so Claude Code picks up the Crundi MCP server, and the
    // lifecycle hooks so the server can track this terminal's agent state.
    // Not for a PC: its tools come through the worker (the worker program is
    // its MCP server), and the hooks cannot reach this server from there.
    if (apiUrl && apiKey && !remote) {
      try { writeMcpConfig(project.path, apiUrl, apiKey, key); } catch { /* non-fatal */ }
      try { writeHooksConfig(project.path); } catch { /* non-fatal */ }
    }

    // Terminal id is generated up-front so it can be injected into the PTY env —
    // the hooks read CRUNDI_TERMINAL_ID to attribute events to THIS terminal.
    const id = /^[0-9a-f]{16}$/.test(String(wantId)) && !terminals.has(wantId) ? String(wantId) : genTermId();

    const siblings = entriesForAlias(key);
    const aliasHasLive = siblings.some(t => t.proc);

    // Build the command. Flags stay as discrete tokens so the prompt can be
    // passed as its OWN argv element on Windows (`cmd /c claude … "prompt"`).
    // Embedding the prompt in a single quoted command string breaks under
    // node-pty's Windows command-line quoting — cmd strips/mangles the quotes
    // and claude receives only the first word of the prompt.
    const flagList = [];
    // Which conversation this terminal is about to attach to, so it can claim
    // it — and so it can fork rather than fight if someone already has it.
    let attachedTo = '';
    // On a PC the transcripts are the PC's: resume a named conversation (the
    // PC starts fresh, and says so, when it does not have it), --continue its
    // newest when asked; the interactive default is a new one.
    if (remote) {
      if (sessionMode === 'resume' && resumeId) flagList.push('--resume', String(resumeId));
      else if (sessionMode === 'continue') flagList.push('--continue');
    }
    else if (sessionMode === 'resume' && resumeId) { flagList.push('--resume', resumeId); attachedTo = String(resumeId); }
    else if (sessionMode === 'continue') { flagList.push('--continue'); attachedTo = newestTranscriptId(project.path); }
    else if (sessionMode === 'new') { /* explicit fresh session — no --continue */ }
    // Interactive default: resume a prior conversation only when one exists AND
    // no other live terminal is attached (avoids "No conversation found" and
    // two --continue clobbering the same session file).
    else if (!aliasHasLive && hasExistingConversation(project.path)) { flagList.push('--continue'); attachedTo = newestTranscriptId(project.path); }
    // Two processes resuming one transcript both write to it and the loser's
    // turns are silently lost. Forking copies the history into a new id and
    // leaves the original with whoever already had it.
    const forking = !!attachedTo && isSessionClaimed(attachedTo);
    if (forking) flagList.push('--fork-session');
    if (model) flagList.push('--model', String(model));
    if (effort) flagList.push('--effort', String(effort));
    if (skipPermissions) flagList.push('--dangerously-skip-permissions');
    else if (!shellOnly && !rawCommand) {
      // Bypass through Claude Code's own mode cycle (capability
      // 'chat-launch-bypass'), unless Claude Code refuses the flag (as root).
      const bypassBlocked = remote ? '' : skipPermissionsBlocker();
      if (!bypassBlocked) flagList.push('--allow-dangerously-skip-permissions');
      // The default for new chats (chat-defaults.js) when the launch names no
      // mode; not for an unattended run (a prompt, or Crundi's layer only).
      let mode = normalMode(permissionMode) || '';
      let d = null;
      if (!prompt && userLayers) { try { d = chatDefaults(config.dataDir).get(); } catch { d = null; /* no default */ } }
      if (!mode && d) mode = d.permissionMode || '';
      // No --autocompact since phase 4: the window is Claude Code's own setting
      // per model (docs/build/redesign-4.md, 2.3).
      if (mode === 'bypassPermissions' && bypassBlocked) mode = '';
      if (mode) flagList.push('--permission-mode', mode);
    }
    // What this Claude is told about the machine it woke up on. See
    // system-prompt.js. This is the one flag here whose value contains spaces,
    // which is why the bash path below has to quote at all.
    flagList.push(...systemPromptArgs({ project: key, userLayers, ...(remote ? { extra: remoteTerminalLayer() } : {}) }));
    // Commits and PRs say they were made with Crundi (see attribution.js).
    // On a PC the settings go inline: the file is on this server.
    if (remote) { const at = attributionFor(project.path); if (at) flagList.push('--settings', JSON.stringify({ attribution: at })); }
    else flagList.push(...attributionArgs(project.path, config.dataDir));
    const cleanPrompt = prompt ? String(prompt).replace(/[\r\n]+/g, ' ').trim() : '';

    const shell = isWin ? 'cmd.exe' : '/bin/bash';
    const buildShellArgs = (flags) => {
      if (shellOnly) {
        // "Empty shell": just an interactive shell, no command.
        return isWin ? [] : ['-i'];
      }
      if (rawCommand) {
        return isWin ? ['/c', String(rawCommand)] : ['-c', String(rawCommand)];
      }
      if (isWin) {
        // Discrete tokens → node-pty quotes the spaced prompt token correctly.
        const tokens = ['claude', ...flags];
        if (cleanPrompt) tokens.push(cleanPrompt);
        return ['/c', ...tokens];
      }
      // bash -c takes ONE command string; double-quote the prompt and escape
      // shell-special chars so it survives intact. Flag VALUES need the same
      // care: joining them raw was fine while every value was a bare word like
      // `opus`, but a value containing a space (the system prompt) would be
      // split into separate argv entries by the shell, and the CLI would reject
      // the leftovers rather than say anything about a prompt.
      let cmd = 'claude' + (flags.length ? ' ' + flags.map(shQuote).join(' ') : '');
      if (cleanPrompt) cmd += ' "' + cleanPrompt.replace(/(["\\$`])/g, '\\$1') + '"';
      return ['-c', cmd];
    };
    const shellArgs = buildShellArgs(flagList);

    const spawnOpts = {
      name: 'xterm-256color',
      cols,
      rows,
      cwd: project.path,
      // Inject the API + this terminal's id so the lifecycle hooks can report
      // state back to Crundi, attributed to this exact terminal.
      env: {
        ...process.env, FORCE_COLOR: '1',
        CRUNDI_TERMINAL_ID: id,
        ...(apiUrl ? { CRUNDI_API_URL: apiUrl } : {}),
        ...(apiKey ? { CRUNDI_API_KEY: apiKey } : {}),
      },
    };

    // On a PC: claude itself (no shell between), its argv as is; its
    // environment has the terminal's id as its chat id (the worker's tool
    // bridge says which one a call is from) and never this server's key.
    // Empty Shell on a PC: the PC's own login shell in the project's folder
    // there (chat.spawn command "shell"), prepared, resumable and pulled back
    // the same way.
    const spawnRemote = (flags) => launchRemote(remote, {
      ...(shellOnly ? { command: 'shell', args: [] } : { args: [...flags, ...(cleanPrompt ? [cleanPrompt] : [])] }),
      cwd: project.path, chatId: id, project: key,
      resumeSessionId: !shellOnly && flags.includes('--resume') ? String(flags[flags.indexOf('--resume') + 1] || '') : '',
      cols, rows,
      env: { FORCE_COLOR: '1', CRUNDI_TERMINAL: '1', CRUNDI_CHAT_ID: id, CRUNDI_PROJECT: key },
    });

    let proc;
    try {
      proc = remote ? await spawnRemote(flagList) : pty.spawn(shell, shellArgs, spawnOpts);
    } catch (err) {
      return { ok: false, error: remote ? (err && err.message ? err.message : String(err)) : `Failed to spawn ${shellOnly ? 'shell' : 'terminal'}: ${err.message}` };
    }
    if (!proc) return { ok: false, error: 'The PC could not start the terminal.' };

    const emitter = new EventEmitter();
    emitter.setMaxListeners(50);

    const nextOrder = Number.isFinite(wantOrder) ? wantOrder : (siblings.length ? Math.max(...siblings.map(t => t.order)) + 1 : 0);
    // A conversation that is picked up again comes with the title it is
    // recorded with (chat-title-store.js), as a chat does: the terminal opens
    // under the name its row in the chooser shows, and a title the person
    // typed for it is still held. Not when the caller names the terminal.
    let carried = null;
    if (givenTitleBy === undefined && attachedTo && !shellOnly && !remote && isLaunchTitle((title && String(title).trim()) || 'Terminal')) {
      try { carried = chatTitleStore().carried(attachedTo); } catch { carried = null; }
    }
    const entry = {
      id,
      alias: key,
      title: carried ? carried.title : ((title && String(title).trim()) || (shellOnly ? 'Shell' : 'Terminal')),
      titleBy: carried ? carried.by : titleByOf(givenTitleBy),
      longTitle: carried ? carried.long : (titleByOf(givenTitleBy) === TITLE_BY_AUTO ? String(givenLongTitle || '') : ''),
      order: nextOrder,
      proc,
      scrollback: '',
      emitter,
      cols,
      rows,
      // How it was launched, so a parked pane can be started the same way.
      // Scheduler runs (a command or a one-shot prompt) are not panes to restore.
      opts: { shellOnly: !!shellOnly, skipPermissions: !!skipPermissions, model: model || '', effort: effort || '',
        restorable: !rawCommand && !cleanPrompt, ...(remote ? { where: remote } : {}) },
      createdAt: Date.now(),
      cwd: project.path,   // where its conversations are kept (the session chooser's label, noteSession)
      where: remote,       // 'worker:<id>' when Claude runs on a PC
      notice: '',          // the last thing its PC said about it (chat.notice)
      quietTimer: null, lastInput: 0, remoteState: '',
    };
    terminals.set(id, entry);
    // A conversation picked up again: the icon of the chat or terminal that had it.
    if (attachedTo && !shellOnly && !remote) { try { const had = chatTitleStore().session(attachedTo); if (had && had.chat) icons().carry(had.chat, id); } catch { /* no icon then */ } }

    // Resuming is a guess: the transcript check can only see what is on disk,
    // and the CLI has the last word on whether a conversation is continuable.
    // When it disagrees it exits 1 immediately, which used to leave the user
    // with a dead terminal reading "No conversation found to continue". Start
    // a fresh session instead - that is what they opened a terminal for.
    const canRetryFresh = flagList.includes('--continue');
    let retriedFresh = false;

    // Claude Code names its session itself and shows it as the window title;
    // the pane takes it (both forms, cut to fit), unless the person named the
    // pane. A shell's window titles are its own business.
    const takeTitle = (data) => {
      if (shellOnly || rawCommand || !String(data).includes('\x1b]')) return;
      for (const raw of windowTitlesIn(data)) {
        const t = claudeWindowTitle(raw);
        if (!t || t === entry.claudeTitle) continue;
        entry.claudeTitle = t;
        const named = titlesFromChat(t);
        // Kept above all the same: "Let Claude name it" uses the last one seen.
        if (!named || titleHeld(entry.titleBy)) continue;
        const r = rename(id, named.title, { auto: true, long: named.long });
        if (r.ok && autoTitleCb) { try { autoTitleCb(id); } catch { /* the listener's problem */ } }
      }
    };

    // A PC terminal: output after a pause in typing is Claude at work; the
    // screen going quiet is a turn over. (Keystrokes echo, so output within a
    // moment of input does not count.)
    const remoteState = (state) => {
      if (!remote || entry.remoteState === state) return;
      entry.remoteState = state;
      if (remoteStateCb) { try { remoteStateCb(id, state); } catch { /* the listener's problem */ } }
    };
    const remoteActivity = () => {
      if (!remote || Date.now() - entry.lastInput < 600) return;
      remoteState('working');
      clearTimeout(entry.quietTimer);
      entry.quietTimer = setTimeout(() => remoteState('idle'), REMOTE_QUIET_MS);
      entry.quietTimer.unref?.();
    };

    const wire = (p) => {
      if (remote && typeof p.onNotice === 'function') {
        p.onNotice((text) => {
          entry.notice = String(text || '').slice(0, 600);
          emitter.emit('data', `\r\n\x1b[2m[Crundi] ${pcOf(entry)?.name || 'The PC'}: ${entry.notice}\x1b[0m\r\n`);
          if (metaCb) { try { metaCb(id); } catch { /* the listener's problem */ } }
        });
      }
      p.onData((data) => {
        takeTitle(data);
        remoteActivity();
        // Append to scrollback (trim if too long)
        entry.scrollback += data;
        if (entry.scrollback.length > MAX_SCROLLBACK) {
          entry.scrollback = entry.scrollback.slice(-MAX_SCROLLBACK);
        }
        // Broadcast to WebSocket subscribers
        emitter.emit('data', data);
      });

      p.onExit(({ exitCode }) => {
        if (exitCode !== 0 && canRetryFresh && !retriedFresh
            && /No conversation found/i.test(stripAnsi(entry.scrollback))) {
          retriedFresh = true;
          // --fork-session is only meaningful next to --resume/--continue, so
          // it has to go with it or the retry trades one startup failure for
          // another.
          const fresh = flagList.filter(f => f !== '--continue' && f !== '--fork-session');
          console.log(`[claude-terminals] "${key}" (${id}) had nothing to continue - starting a fresh session`);
          let next;
          if (remote) {
            entry.proc = null;
            spawnRemote(fresh).then((n) => {
              if (!terminals.has(id)) { try { n.kill(); } catch { /* gone */ } return; }
              entry.scrollback = '';
              entry.proc = n;
              emitter.emit('data', `\x1b[2J\x1b[3J\x1b[H`);
              wire(n);
            }, (err) => { emitter.emit('data', `\r\n[Could not start a fresh session: ${err.message}]\r\n`); });
            return;
          }
          try {
            next = pty.spawn(shell, buildShellArgs(fresh), spawnOpts);
          } catch (err) {
            entry.proc = null;
            emitter.emit('data', `\r\n[Could not start a fresh session: ${err.message}]\r\n`);
            return;
          }
          // Drop the failed attempt's output so the error is not left on screen.
          entry.scrollback = '';
          entry.proc = next;
          // Clear any attached viewer too, not just the stored scrollback.
          emitter.emit('data', `\x1b[2J\x1b[3J\x1b[H`);
          wire(next);
          return;
        }
        console.log(`[claude-terminals] "${key}" (${id}) exited (code ${exitCode})`);
        entry.proc = null;
        clearTimeout(entry.quietTimer);
        remoteState('idle');
        releaseSession('term:' + id);
        emitter.emit('data', `\r\n[Process exited with code ${exitCode}]\r\n`);
      });
    };
    wire(proc);

    // A fork lands on an id we can never observe from a PTY, so it claims
    // nothing — which is correct: it is not attached to the original either.
    if (!forking && attachedTo) { entry.sessionId = attachedTo; claimSession('term:' + id, attachedTo); }
    // For the session chooser: the conversation it picked up is this
    // terminal's now. A fork's own id comes later, from its hooks
    // (setSessionId); it takes its parent's title until it has one.
    if (forking) entry.forkedFrom = attachedTo; else noteSession(entry);

    console.log(`[claude-terminals] Spawned claude "${entry.title}" for "${key}" (${id}) in ${project.path} (${cols}x${rows})${remote ? ` on ${remote}` : ''}`);
    return { ok: true, id, project: key, title: entry.title, order: entry.order, forked: forking };
  }

  /**
   * Close a single terminal by id.
   */
  function close(id) {
    const entry = terminals.get(id);
    if (!entry) return { ok: false, error: `No terminal "${id}"` };

    if (entry.proc) {
      try { entry.proc.kill(); } catch { /* ignore */ }
    }
    entry.emitter.removeAllListeners();
    clearTimeout(entry.quietTimer);
    releaseSession('term:' + id);
    terminals.delete(id);
    console.log(`[claude-terminals] Closed "${entry.alias}" (${id})`);
    return { ok: true };
  }

  /**
   * Close every terminal for a project (used when a project is removed).
   */
  function closeProject(alias) {
    const key = alias.toLowerCase();
    let closed = 0;
    for (const t of entriesForAlias(key)) { close(t.id); closed++; }
    return { ok: true, closed };
  }

  /**
   * Write input to a terminal.
   */
  function write(id, data) {
    const entry = terminals.get(id);
    if (!entry?.proc) return;
    entry.lastInput = Date.now();
    entry.proc.write(data);
  }

  /**
   * Resize a terminal.
   */
  function resize(id, cols, rows) {
    const entry = terminals.get(id);
    if (!entry?.proc) return { ok: false, error: `No terminal "${id}"` };
    try {
      entry.proc.resize(cols, rows);
      entry.cols = cols;
      entry.rows = rows;
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  /**
   * Rename a terminal (display title only).
   */
  function rename(id, title, { auto = false, long = '' } = {}) {
    const entry = terminals.get(id);
    if (!entry) return { ok: false, error: `No terminal "${id}"` };
    // Same rule as a chat: a title the person typed (or one restored from a
    // save that did not say who typed it) is not replaced by Claude.
    if (auto && titleHeld(entry.titleBy)) return { ok: false, error: heldTitleError('terminal'), keptTitle: entry.title };
    entry.title = (title && String(title).trim()) || 'Terminal';
    entry.longTitle = auto ? String(long || '') : '';
    entry.titleBy = auto ? TITLE_BY_AUTO : TITLE_BY_PERSON;
    titleChanged(id);
    return { ok: true, title: entry.title, titleBy: entry.titleBy, ...(entry.longTitle ? { long: entry.longTitle } : {}) };
  }

  // Told when a terminal's title, or who named it, changes: webapp.js writes
  // the pane records down at once (see panes.js snapshot()).
  let titleCb = null;
  function titleChanged(id) {
    noteSession(terminals.get(id));
    if (titleCb) { try { titleCb(id); } catch { /* the listener's problem */ } }
  }

  /**
   * "Let Claude name it": the person gives the title back. A Claude
   * terminal's name is the title Claude Code shows for its session: the last
   * one seen is taken at once (`when: 'now'`); when none was seen yet, the
   * next one it shows is (`'next-turn'`). A plain shell has no Claude to name it.
   */
  function letClaudeName(id) {
    const entry = terminals.get(id);
    if (!entry) return { ok: false, error: `No terminal "${id}"` };
    if (entry.opts && entry.opts.shellOnly) return { ok: false, error: 'A plain shell has no Claude to name it.' };
    entry.titleBy = TITLE_BY_AUTO;
    titleChanged(id);
    const named = entry.claudeTitle ? titlesFromChat(entry.claudeTitle) : null;
    if (named) {
      const r = rename(id, named.title, { auto: true, long: named.long });
      if (r.ok) return { ok: true, when: 'now', title: entry.title, titleBy: entry.titleBy, ...(entry.longTitle ? { long: entry.longTitle } : {}) };
    }
    return { ok: true, when: 'next-turn', title: entry.title, titleBy: entry.titleBy };
  }

  /**
   * Reorder a project's terminals to match the given id sequence. Ids not in
   * the list keep a stable relative order after the listed ones.
   */
  function setOrder(alias, ids) {
    const key = alias.toLowerCase();
    if (!Array.isArray(ids)) return { ok: false, error: 'ids must be an array' };
    let n = 0;
    for (const id of ids) {
      const entry = terminals.get(id);
      if (entry && entry.alias === key) entry.order = n++;
    }
    for (const t of entriesForAlias(key)) {
      if (!ids.includes(t.id)) t.order = n++;
    }
    return { ok: true };
  }

  /**
   * Get scrollback buffer for a terminal.
   */
  function getScrollback(id) {
    const entry = terminals.get(id);
    return entry?.scrollback || '';
  }

  /**
   * Subscribe to terminal output.
   */
  function on(id, handler) {
    const entry = terminals.get(id);
    if (entry) entry.emitter.on('data', handler);
  }

  /**
   * Unsubscribe from terminal output.
   */
  function off(id, handler) {
    const entry = terminals.get(id);
    if (entry) entry.emitter.off('data', handler);
  }

  /**
   * Close all terminals (for shutdown).
   */
  function closeAll() {
    for (const id of [...terminals.keys()]) {
      close(id);
    }
  }

  function info(id) {
    const entry = terminals.get(id);
    if (!entry) return null;
    return { id, alias: entry.alias, title: entry.title, scrollback: entry.scrollback };
  }

  /**
   * The conversation a Claude terminal is really on. A PTY cannot say, but its
   * lifecycle hooks carry session_id on every event, which covers fresh
   * sessions and forks that the launch flags could only guess at.
   */
  function setSessionId(id, sid) {
    const entry = terminals.get(id);
    if (!entry || !sid || entry.opts?.shellOnly || entry.sessionId === sid) return;
    const from = entry.sessionId || entry.forkedFrom || '';
    if (entry.sessionId) releaseSession('term:' + id);
    entry.sessionId = String(sid);
    claimSession('term:' + id, entry.sessionId);
    noteSession(entry, from);
  }

  /**
   * A Claude terminal is on conversation entry.sessionId (known from its
   * launch flags or its hooks) and its title reads as it does: written down
   * for the session chooser (chat-title-store.js), the same record a chat
   * keeps. A plain shell has no conversation; one on a PC keeps its there.
   */
  function noteSession(entry, from = '') {
    if (!entry || !entry.sessionId || !entry.cwd || entry.where || (entry.opts && entry.opts.shellOnly)) return;
    try {
      chatTitleStore().note({ chat: entry.id, uuid: entry.sessionId, cwd: entry.cwd, title: entry.title, long: entry.longTitle, by: entry.titleBy, from });
    } catch { /* a label for the chooser, never worth failing a terminal for */ }
  }

  /** Launch options and conversation, for parking and bringing back. */
  function meta(id) {
    const e = terminals.get(id);
    if (!e) return null;
    return {
      id: e.id, alias: e.alias, title: e.title, order: e.order,
      titleBy: e.titleBy || '', titleHeld: titleHeld(e.titleBy), longTitle: e.longTitle || '',
      sessionId: e.sessionId || '', running: !!e.proc, createdAt: e.createdAt || 0, where: e.where || '',
      ...(e.opts || { shellOnly: false, skipPermissions: false, model: '', effort: '', restorable: false }),
    };
  }

  // Told when a pane takes the title Claude Code gave its session.
  let autoTitleCb = null;
  function onAutoTitle(cb) { autoTitleCb = cb; }

  /** Tell the open PC terminals that their PC came or went: how many panes changed. */
  function remoteChanged(where) {
    let n = 0;
    for (const t of terminals.values()) {
      if (!t.where || (where && t.where !== where)) continue;
      const k = JSON.stringify(pcOf(t));
      if (k !== t.lastPc) { t.lastPc = k; n++; }
    }
    return n;
  }

  const self = {
    list, create, close, closeProject, write, resize, rename, setOrder, getScrollback, on, off, closeAll, info,
    setSessionId, meta, onAutoTitle, remoteChanged, letClaudeName, setIcon,
    /** A terminal's title or who named it changed: cb(id). */
    onTitle(cb) { titleCb = typeof cb === 'function' ? cb : null; },
    /** Terminals on a worker PC: the launcher and the status the pane shows (src/workers-chats.js). */
    setRemote({ launch, status } = {}) { if (typeof launch === 'function') launchRemote = launch; if (typeof status === 'function') remoteStatus = status; },
    /** A PC terminal's state from its output: cb(id, 'working'|'idle'). */
    onRemoteState(cb) { remoteStateCb = typeof cb === 'function' ? cb : null; },
    /** A PC terminal's pane changed (a notice from its PC): cb(id). */
    onMeta(cb) { metaCb = typeof cb === 'function' ? cb : null; },
    set apiUrl(v) { apiUrl = v; },
    get apiUrl() { return apiUrl; },
    set apiKey(v) { apiKey = v; },
    get apiKey() { return apiKey; },
  };
  return self;
}
