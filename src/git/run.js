/**
 * git/run.js — how the git engine runs git, and what every part of it shares.
 *
 * Every call is asynchronous (spawn, never execFileSync: it would block the
 * server), with the arguments as an array, windowsHide, a timeout for local
 * reads, an AbortSignal to cancel, and an environment that never waits for a
 * person: no terminal prompts, no editor, C locale so git's words can be read,
 * and no optional locks on reads (a read never takes the index lock).
 *
 * Errors are GitError { code, message, detail }: `message` a plain sentence
 * for the person, `detail` git's own words. Names from outside are checked
 * here before they reach git (refs, hashes, paths), and writing operations go
 * one at a time per repository, in order, through withRepoLock.
 *
 * Nothing here knows about projects, aliases or HTTP: every function takes
 * `dir`, an absolute path of a working copy.
 */

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { realpathSync, statSync, lstatSync, existsSync, rmSync, readFileSync } from 'node:fs';
import { devNull } from 'node:os';
import { resolve, isAbsolute, sep, join, dirname, relative } from 'node:path';

import { errorText, ERRORS } from './words.js';

/** Every code a GitError can carry. */
export const CODES = Object.keys(ERRORS);

/** user:token@ (and user@ with a password) out of remote addresses and git's words shown to a person. */
export function scrub(text) {
  return String(text ?? '').replace(/([a-z][a-z0-9+.-]*:\/\/)[^/@\s:]+(:[^/@\s]*)?@/gi, '$1');
}

export class GitError extends Error {
  /**
   * @param {string} code one of CODES (words.js ERRORS)
   * @param {string} [message] a plain sentence for the person
   * @param {string} [detail] git's own words
   * @param {object} [extra] more fields for the caller (files, worktree, commits, ...)
   */
  constructor(code, message, detail = '', extra = {}) {
    super(message || errorText(code, extra));
    this.name = 'GitError';
    this.code = code;
    this.detail = scrub(String(detail || '').trim());
    Object.assign(this, extra);
  }
  toJSON() {
    const out = { code: this.code, message: this.message, detail: this.detail };
    for (const k of Object.keys(this)) if (!['name', 'code', 'detail', 'message'].includes(k)) out[k] = this[k];
    return out;
  }
}

/**
 * The files git lists under "would be overwritten" and similar: one per tab-indented line,
 * or (some versions and commands, F80) all on one line indented by spaces.
 */
export function listedFiles(stderr) {
  const out = [];
  const lines = String(stderr).split(/\r?\n/);
  let on = false;
  for (const l of lines) {
    if (/would be (overwritten|removed)|untracked working tree files|not uptodate|needs merge/i.test(l)) { on = true; continue; }
    if (on && /^\t/.test(l)) out.push(l.replace(/^\t+/, '').trim());
    else if (on && /^ {2,}\S/.test(l)) out.push(...l.trim().split(/\s+/));
    else if (on && l.trim()) on = false;
  }
  return [...new Set(out.filter(Boolean))];
}

/** git's stderr (and stdout, for merge and push) to a GitError, or null when nothing is recognised. */
export function classify(stderr, stdout = '') {
  const s = String(stderr || '');
  const both = s + '\n' + String(stdout || '');
  if (/not a git repository/i.test(s)) return new GitError('not-a-repo', '', s);
  if (/index\.lock': File exists|Unable to create '.*\.lock'|cannot lock ref .*: Unable to create|is at .* but expected|another git process seems to be running/i.test(s)) {
    if (/cannot lock ref .* but expected/i.test(s)) return new GitError('stale', '', s);
    return new GitError('locked', '', s);
  }
  if (/is already checked out at '([^']+)'|is already used by worktree at '([^']+)'|already checked out at '([^']+)'/i.test(s)) {
    const m = s.match(/(?:checked out|used by worktree) at '([^']+)'/i);
    return new GitError('checked-out-elsewhere', m ? `That branch is checked out in another worktree, at ${m[1]}.` : '', s, { worktree: m ? m[1] : null });
  }
  if (/would be overwritten by|untracked working tree files would be|Please commit your changes or stash them|Your local changes .* would be|cannot (rebase|pull with rebase): You have unstaged changes|Your index contains uncommitted changes|contains uncommitted changes/i.test(s)) {
    return new GitError('dirty', '', s, { files: listedFiles(s) });
  }
  if (/The previous cherry-pick is now empty|is now empty, possibly due to conflict resolution/i.test(both)) return new GitError('empty', '', s || stdout);
  // git commit's own status when there is nothing to commit; it can also say the branch has diverged, which is not the fault.
  if (/^(nothing to commit|nothing added to commit|no changes added to commit)/m.test(both)) return new GitError('empty', '', s || stdout);
  if (/you need to resolve your current index first|Committing is not possible because you have unmerged files|Pulling is not possible because you have unmerged files|Merging is not possible because you have unmerged files/i.test(s)) return new GitError('unresolved', '', s);
  if (/CONFLICT \(|Merge conflict in|Automatic merge failed/.test(both) || /could not apply|after resolving the conflicts|fix conflicts and then|Resolve all conflicts manually|needs merge|you need to resolve your current index first|unmerged files|is unmerged/i.test(both)) {
    return new GitError('conflict', '', s || stdout);
  }
  if (/You have not concluded your merge|MERGE_HEAD exists|cherry-pick is already in progress|revert is already in progress|rebase-merge directory|rebase-apply directory|It seems that there is already a|in the middle of (a|another) |a cherry-pick or revert is already in progress/i.test(s)) {
    return new GitError('in-progress', '', s);
  }
  if (/no cherry-pick or revert in progress|No rebase in progress|There is no merge to abort|no merge in progress|There is no merge in progress|MERGE_HEAD missing|no cherry-pick in progress|no revert in progress/i.test(s)) {
    return new GitError('nothing-in-progress', '', s);
  }
  if (/\(stale info\)/i.test(both)) return new GitError('remote-moved', '', s || stdout);
  if (/pre-receive hook declined|hook declined|\(hook declined\)|pre-commit hook|commit-msg hook|hook .* (failed|refused)/i.test(both)) return new GitError('hook', '', s || stdout);
  if (/Not possible to fast-forward|Diverging branches can't be fast-forwarded|have diverged/i.test(both)) return new GitError('diverged', '', s || stdout);
  if (/\(non-fast-forward\)|\(fetch first\)|Updates were rejected because the (tip|remote)/i.test(both)) {
    return new GitError('non-fast-forward', '', s || stdout);
  }
  if (/\[remote rejected\]|\[rejected\]|failed to push some refs/i.test(both)) return new GitError('rejected', '', s || stdout);
  if (/No configured push destination|does not appear to be a git repository|No such remote|no remote repository specified/i.test(s) && !/Could not read from remote/i.test(s)) return new GitError('no-remote', '', s);
  if (/is locked|locked working tree/i.test(s) && /worktree/i.test(s)) return new GitError('locked', '', s);
  if (/has no upstream branch|no upstream configured|There is no tracking information|no tracking information for the current branch/i.test(s)) return new GitError('no-upstream', '', s);
  if (/Authentication failed|could not read (Username|Password)|terminal prompts disabled|Permission denied \(publickey|Host key verification failed|HTTP Basic: Access denied|invalid username or password|403 Forbidden/i.test(s)) return new GitError('auth', '', s);
  if (/Could not resolve host|Connection refused|Connection timed out|unable to access|Could not read from remote repository|does not appear to be a git repository|repository .* not found/i.test(s)) return new GitError('network', '', s);
  if (/Please tell me who you are|unable to auto-detect email address|empty ident name/i.test(s)) return new GitError('no-identity', '', s);
  if (/nothing to commit|nothing added to commit|no changes added to commit|The previous cherry-pick is now empty|is now empty|nothing to commit, working tree clean/i.test(both)) return new GitError('empty', '', s || stdout);
  if (/not fully merged/i.test(s)) return new GitError('not-merged', '', s);
  if (/Cannot delete branch .* checked out at|cannot delete branch .* used by worktree/i.test(s)) return new GitError('current-branch', '', s);
  if (/is a merge but no -m option was given/i.test(s)) return new GitError('need-parent', '', s);
  if (/already exists/i.test(s)) return new GitError('exists', '', s);
  if (/unknown revision|bad revision|not a valid object name|invalid reference|did not match any|Needed a single revision|not a commit|bad object|ambiguous argument|unknown switch|is not a valid branch name|not a valid ref|no such ref|couldn't find remote ref|does not point to a commit|not a valid commit/i.test(s)) {
    return new GitError('bad-ref', '', s);
  }
  if (/does not have any commits yet|bad default revision 'HEAD'|unborn/i.test(s)) return new GitError('no-commits', '', s);
  if (/outside repository|is outside repository|beyond a symbolic link/i.test(s)) return new GitError('bad-path', '', s);
  return null;
}

// ─── Running git ───

const READ_TIMEOUT = 30000;
/** A local write (a commit and its hooks, a big checkout) is stopped after this: generous, never for ever. */
// 30 minutes (F201): a commit hook that runs a long test suite, a long rebase. Behind it the others answer
// busy at once (contract 8), and a commit can be cancelled.
export const WRITE_TIMEOUT = 30 * 60 * 1000;
/** A network call can be cancelled; this is only the outer limit. */
export const NETWORK_TIMEOUT = 30 * 60 * 1000;

/** Environment for every git call: no prompts, no editor, readable words. */
export function gitEnv({ write = false, env = {} } = {}) {
  const e = { ...process.env };
  e.GIT_TERMINAL_PROMPT = '0';
  e.GIT_EDITOR = 'true';
  e.GIT_SEQUENCE_EDITOR = 'true';
  e.GIT_MERGE_AUTOEDIT = 'no';
  e.GIT_PAGER = 'cat';
  e.PAGER = 'cat';
  e.LC_ALL = 'C';
  e.LANGUAGE = 'C';
  // No window asking for a password on the machine's desktop either: not ssh's askpass,
  // not Git Credential Manager. A helper or askpass the person set up still works.
  if (!e.GIT_ASKPASS) delete e.SSH_ASKPASS;
  e.SSH_ASKPASS_REQUIRE = 'never';
  e.GCM_INTERACTIVE = 'never';
  if (!write) e.GIT_OPTIONAL_LOCKS = '0';
  else delete e.GIT_OPTIONAL_LOCKS;
  return Object.assign(e, env);
}

/**
 * The environment of a network call: GIT_SSH_COMMAND with -oBatchMode=yes, so ssh fails
 * at once instead of asking for a password or a host key; left alone when the person
 * set GIT_SSH_COMMAND, GIT_SSH or core.sshCommand themselves.
 */
export async function netEnv(dir) {
  if (process.env.GIT_SSH_COMMAND || process.env.GIT_SSH) return {};
  const r = await git(dir, ['config', '--get', 'core.sshCommand'], { ok: [0, 1], timeout: 5000 }).catch(() => ({ code: 1, stdout: '' }));
  if (r.code === 0 && String(r.stdout).trim()) return {};
  return { GIT_SSH_COMMAND: 'ssh -oBatchMode=yes' };
}

// ─── Many paths (F202) ───
//
// A Windows command line ends near 32,767 characters: a discard of some hundreds of files in one git call
// failed there. Commands that read their paths from stdin are given them so; the others get them in
// batches whose line stays well under that.

const FROM_STDIN = new Set(['add', 'checkout', 'reset', 'restore', 'commit', 'rm', 'stash']);
/** Paths in batches of at most `max` characters of command line (and at most 1,000 paths). */
export function pathBatches(paths, max = 20000) {
  const out = [];
  let cur = []; let len = 0;
  for (const p of paths) {
    const n = String(p).length + 3;
    if (cur.length && (len + n > max || cur.length >= 1000)) { out.push(cur); cur = []; len = 0; }
    cur.push(p); len += n;
  }
  if (cur.length) out.push(cur);
  return out;
}
/**
 * git `args` on many `paths` (pathspecs, as given): --pathspec-from-file on stdin where the command takes it
 * (git 2.26), else one call per batch. → the last call's result, its stdout the batches' joined.
 */
export async function gitPaths(dir, args, paths, o = {}) {
  const list = [...paths];
  if (!list.length) return { code: 0, stdout: o.binary ? Buffer.alloc(0) : '', stderr: '' };
  const sub = args[0] === 'stash' ? (args[1] === 'push' ? 'stash' : '') : args[0];
  if (FROM_STDIN.has(sub) && o.input === undefined && (await gitAtLeast(2, 26).catch(() => false))) {
    return git(dir, [...args, '--pathspec-from-file=-', '--pathspec-file-nul'], { ...o, input: list.join('\0') + '\0' });
  }
  let last = null; const outs = [];
  for (const b of pathBatches(list)) { last = await git(dir, [...args, '--', ...b], o); outs.push(last.stdout); }
  return { ...last, stdout: o.binary ? Buffer.concat(outs) : outs.join('') };
}

/** Options git takes before the subcommand on every call. */
const PRE = ['-c', 'core.quotepath=false', '-c', 'color.ui=false', '-c', 'advice.detachedHead=false', '-c', 'core.pager=cat'];

// ─── A collaborator's worktree: git never goes into a repository inside it (F183) ───
//
// A folder with its own .git in their worktree is theirs to write, config included: core.fsmonitor or a
// clean filter there would run a program as this server's user, outside their sandbox, the moment git
// looked inside it (a status or diff of a submodule runs git in it). So for every call under a confined
// root git is told not to: submodules ignored on every status and diff, no fsmonitor, no recursion.
//
// Nor does it run a program the worktree names (F226, F227): a hook, where core.hooksPath lies inside the
// repository, or a filter, diff or merge driver of the server's own config that their .gitattributes picks.
// Filters and drivers are off for every confined call. A collaborator's own request runs git in a sandbox
// where there is one (confinedRequest), and there their hooks run; everywhere else hooks are off too.
const confinedRoots = new Set();
const requests = new AsyncLocalStorage(); // { launch } of the collaborator's request being answered
/** Answer a request in which git may be sandboxed: fn, then inside it sandboxRequest(launch) once it is known. */
export function confinedRequest(fn) { return requests.run({ launch: null }, fn); }
/** launch({ args, cwd, env }) → { bin, args, env } runs git in a sandbox, or null when there is none. */
export function sandboxRequest(launch) { const s = requests.getStore(); if (s) s.launch = launch; }
const cmpPath = (x) => (process.platform === 'win32' || process.platform === 'darwin' ? x.toLowerCase() : x);
/** Every git call in `root` and below is confined from now on (the routes call it for a collaborator's root). */
export function confineGit(root) {
  if (!root) return;
  const given = resolve(String(root));
  confinedRoots.add(cmpPath(given));
  // Its real path too (F228): git answers with that one. A folder not made yet: the nearest one above it that is.
  let at = given; const rest = [];
  for (;;) {
    try { confinedRoots.add(cmpPath(join(realpathSync.native(at), ...rest))); return; } catch {}
    const up = dirname(at);
    if (up === at) return;
    rest.unshift(at.slice(up.length).replace(/^[\\/]+/, '')); at = up;
  }
}
export function isConfinedDir(dir) {
  if (!confinedRoots.size || !dir) return false;
  const d = cmpPath(resolve(String(dir)));
  for (const r of confinedRoots) if (d === r || d.startsWith(r.endsWith(sep) ? r : r + sep)) return true;
  return false;
}
const CONFINED_PRE = ['-c', 'core.fsmonitor=false', '-c', 'diff.ignoreSubmodules=all', '-c', 'status.submoduleSummary=false',
  '-c', 'submodule.recurse=false', '-c', 'push.recurseSubmodules=no', '-c', 'fetch.recurseSubmodules=no', '-c', 'core.untrackedCache=false',
  '-c', 'gc.auto=0', '-c', 'maintenance.auto=false'];

/** What the git config of `dir` names as programs: { filters, merges, hooks }, the names. Reading it runs none of them. */
async function configPrograms(dir) {
  const r = await git(dir, ['config', '--list', '--name-only', '-z'], { ok: [0, 1, 128, 129], timeout: 10000, plain: true });
  const names = { filter: new Set(), merge: new Set(), hook: new Set() };
  for (const k of String(r.stdout).split('\0')) {
    const m = /^(filter|merge|hook)\.([\s\S]+)\.([a-z]+)$/.exec(k);
    if (m && /^(clean|smudge|process|required|driver|command|event)$/.test(m[3])) names[m[1]].add(m[2]);
  }
  return names;
}
/**
 * The names of these paths' filters, of those the config really defines: a file kept through one (git-lfs)
 * would be stored whole with the filter off, so the routes refuse it. → [{ file, filter }]
 */
export async function filteredFiles(dir, files) {
  const { filter } = await configPrograms(dir);
  if (!filter.size || !files.length) return [];
  const r = await git(dir, ['check-attr', '-z', '--stdin', 'filter'], { input: files.join('\0') + '\0' });
  const f = String(r.stdout).split('\0'); const out = [];
  for (let i = 0; i + 2 < f.length; i += 3) if (filter.has(f[i + 2])) out.push({ file: f[i], filter: f[i + 2] });
  return out;
}
/** Those programs off, as options before the subcommand. A name with '=' in it goes by the environment (-c ends at the first one). */
async function programsOff(dir, hooksToo) {
  const { filter, merge, hook } = await configPrograms(dir);
  const set = [];
  for (const n of filter) for (const [k, v] of [['clean', ''], ['smudge', ''], ['process', ''], ['required', 'false']]) set.push([`filter.${n}.${k}`, v]);
  for (const n of merge) set.push([`merge.${n}.driver`, 'false']);
  if (hooksToo) { set.push(['core.hooksPath', devNull]); for (const n of hook) set.push([`hook.${n}.enabled`, 'false']); }
  const pre = []; const env = {}; let n = 0;
  for (const [k, v] of set) {
    if (!k.includes('=')) { pre.push('-c', `${k}=${v}`); continue; }
    env[`GIT_CONFIG_KEY_${n}`] = k; env[`GIT_CONFIG_VALUE_${n}`] = v; n++;
  }
  if (n) env.GIT_CONFIG_COUNT = String(n);
  return { pre, env };
}
const DIFFERS = new Set(['diff', 'diff-files', 'diff-index', 'diff-tree', 'log', 'show']);
const SUBMODULE_LOOKERS = new Set(['status', 'diff', 'diff-files', 'diff-index', 'commit']);
/** The arguments of a confined call: submodules ignored, whatever the caller asked. */
export function confinedArgs(args) {
  if (DIFFERS.has(args[0])) args = [args[0], '--no-ext-diff', '--no-textconv', ...args.slice(1)];
  if (!SUBMODULE_LOOKERS.has(args[0])) return args;
  const rest = args.slice(1).filter((a) => !/^--ignore-submodules(=|$)/.test(a));
  // commit takes no --ignore-submodules: the config above holds it there.
  return args[0] === 'commit' ? [args[0], ...rest] : [args[0], '--ignore-submodules=all', ...rest];
}

/**
 * Run git in `dir`.
 * @param {string} dir absolute path of a working copy (or any folder, for init and --version)
 * @param {string[]} args the arguments, as an array
 * @param {object} [o]
 * @param {AbortSignal} [o.signal] cancels: git is stopped and a lock it left is cleared
 * @param {number} [o.timeout] ms; reads default to 30 s, writes to WRITE_TIMEOUT, network calls to NETWORK_TIMEOUT
 * @param {string|Buffer} [o.input] written to git's stdin
 * @param {number} [o.maxBuffer] bytes of stdout kept (default 64 MB); more is 'too-large' unless o.truncate
 * @param {boolean} [o.truncate] keep the first maxBuffer bytes and stop git, instead of failing
 * @param {(line: string) => void} [o.onProgress] each line of stderr as it comes (split on \r and \n)
 * @param {boolean} [o.write] a writing call: takes optional locks, stopped after WRITE_TIMEOUT
 * @param {boolean} [o.network] talks to a remote: ssh in BatchMode, stopped after NETWORK_TIMEOUT (cancel it with signal)
 * @param {boolean} [o.binary] stdout as a Buffer, for content that may not be UTF-8
 * @param {number[]} [o.ok] exit codes that are not errors (default [0])
 * @param {object} [o.env] more environment
 * @returns {Promise<{ stdout: string, stderr: string, code: number, truncated: boolean }>}
 */
export function git(dir, args, o = {}) {
  const { signal, input, onProgress, write = false, ok = [0], env, truncate = false, network = false, binary = false } = o;
  // A network call: ssh never asks on a console nobody sees (BatchMode), unless the person set their own ssh command.
  if (network) return netEnv(dir).then((e) => git(dir, args, { ...o, network: false, env: { ...e, ...(env || {}) }, timeout: o.timeout !== undefined ? o.timeout : NETWORK_TIMEOUT }));
  // A confined call (above): the programs the config names are looked up first, and switched off.
  if (o.confined === undefined && !o.plain && Array.isArray(args) && isConfinedDir(dir)) {
    const launch = requests.getStore()?.launch || null;
    const boxed = !!launch && !!launch({ args: [], cwd: dir, env: process.env });
    return programsOff(dir, !boxed).then((off) => git(dir, args, { ...o, confined: { ...off, launch: boxed ? launch : null } }));
  }
  const maxBuffer = o.maxBuffer || 64 * 1024 * 1024;
  const timeout = o.timeout !== undefined ? o.timeout : (write ? WRITE_TIMEOUT : READ_TIMEOUT);
  if (!Array.isArray(args)) throw new GitError('bad-input', 'git arguments must be an array.');
  return new Promise((done, fail) => {
    if (signal?.aborted) return fail(new GitError('cancelled'));
    const started = Date.now();
    let child;
    try {
      const c = o.confined || null;
      const full = c ? [...PRE, ...CONFINED_PRE, ...c.pre, ...confinedArgs(args)] : [...PRE, ...args];
      const allEnv = gitEnv({ write, env });
      const box = c?.launch ? c.launch({ args: full, cwd: dir, env: allEnv }) : null;
      if (c?.launch && !box) throw new Error('the sandbox went away');
      child = spawn(box ? box.bin : 'git', box ? box.args : full, {
        cwd: dir, env: { ...(box ? box.env : allEnv), ...(c ? c.env : {}) }, windowsHide: true,
        // Its own process group on Unix, so a cancel stops what git started too (ssh, a helper, a hook).
        detached: process.platform !== 'win32',
        stdio: [input !== undefined ? 'pipe' : 'ignore', 'pipe', 'pipe'],
      });
    } catch (err) { return fail(new GitError('git', 'Git could not be started on this machine.', err.message)); }
    const out = []; let outLen = 0; let truncated = false;
    const errs = []; let errLen = 0; let partial = '';
    let why = null; // 'timeout' | 'cancelled' | 'too-large' | 'truncated'
    const stop = (reason) => { if (why) return; why = reason; killTree(child); };
    child.stdout.on('data', (b) => {
      if (why === 'truncated') return;
      if (outLen + b.length > maxBuffer) {
        if (truncate) { out.push(b.subarray(0, maxBuffer - outLen)); outLen = maxBuffer; truncated = true; stop('truncated'); return; }
        stop('too-large'); return;
      }
      out.push(b); outLen += b.length;
    });
    child.stderr.on('data', (b) => {
      if (errLen < 1024 * 1024) { errs.push(b); errLen += b.length; }
      if (onProgress) {
        partial += b.toString('utf8');
        const parts = partial.split(/[\r\n]/);
        partial = parts.pop();
        for (const p of parts) if (p.trim()) { try { onProgress(scrub(p.trim())); } catch {} }
      }
    });
    const timer = timeout > 0 ? setTimeout(() => stop('timeout'), timeout) : null;
    const onAbort = () => stop('cancelled');
    signal?.addEventListener('abort', onAbort, { once: true });
    if (input !== undefined) {
      child.stdin.on('error', () => {});
      child.stdin.end(input);
    }
    child.on('error', (err) => {
      if (timer) clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      fail(new GitError('git', err.code === 'ENOENT' ? 'Git is not installed on this machine, or not on its PATH.' : 'Git could not be started.', err.message));
    });
    child.on('close', async (code) => {
      if (timer) clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (onProgress && partial.trim()) { try { onProgress(scrub(partial.trim())); } catch {} }
      const raw = Buffer.concat(out);
      const stdout = binary ? raw : raw.toString('utf8');
      const stderr = Buffer.concat(errs).toString('utf8');
      if (why === 'truncated') return done({ stdout, stderr, code: 0, truncated: true });
      if (why === 'cancelled' || why === 'timeout') {
        if (write) await clearStaleLock(dir, started);
        return fail(new GitError(why, '', stderr));
      }
      if (why === 'too-large') return fail(new GitError('too-large', '', stderr));
      if (!ok.includes(code)) {
        const e = classify(stderr, stdout) || new GitError('git', scrub(firstLine(stderr)) || errorText('git'), stderr || stdout);
        e.exitCode = code;
        e.stdout = stdout;
        Object.defineProperty(e, 'stdout', { enumerable: false });
        return fail(e);
      }
      done({ stdout, stderr, code, truncated });
    });
  });
}

/** Stop git and whatever it started: its process group on Unix, its tree on Windows. */
function killTree(child) {
  if (!child.pid) return;
  if (process.platform === 'win32') {
    try { spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => { try { child.kill(); } catch {} }); } catch { try { child.kill(); } catch {} }
    return;
  }
  try { process.kill(-child.pid, 'SIGTERM'); } catch { try { child.kill('SIGTERM'); } catch {} }
}

/**
 * The line of git's stderr that says what went wrong, without "fatal:" or "error:", for a GitError's message
 * when nothing else fits.
 * git often writes what it was doing before the reason ("Preparing worktree
 * (new branch 'x')", "Author identity unknown", "To <url>"), so the first
 * fatal: or error: line wins; only when there is none, the first line that is
 * not a hint (as before).
 */
export function firstLine(stderr) {
  const lines = String(stderr || '').split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !/^hint:/i.test(s));
  const l = lines.find((s) => /^(fatal|error):/i.test(s)) || lines[0];
  return l ? l.replace(/^(fatal|error|warning):\s*/i, '').replace(/^./, (c) => c.toUpperCase()) : '';
}

/**
 * After a cancelled or timed-out write, git may have left its index lock behind
 * (on Windows it is killed outright, with no chance to clean up). A lock made
 * after the call started belongs to the git we stopped, so it goes.
 */
async function clearStaleLock(dir, since) {
  try {
    const p = await repoPaths(dir).catch(() => null);
    if (!p) return;
    for (const f of [join(p.gitDir, 'index.lock'), join(p.commonDir, 'packed-refs.lock'), join(p.gitDir, 'HEAD.lock')]) {
      try { if (statSync(f).mtimeMs >= since - 1000) rmSync(f, { force: true }); } catch {}
    }
  } catch {}
}

/** The installed git's version as [major, minor, patch], asked once. */
let versionP = null;
export function gitVersion() {
  if (!versionP) {
    versionP = git(process.cwd(), ['--version'], { timeout: 10000 })
      .then((r) => { const m = r.stdout.match(/(\d+)\.(\d+)(?:\.(\d+))?/); return m ? [+m[1], +m[2], +(m[3] || 0)] : [0, 0, 0]; })
      .catch(() => { versionP = null; return [0, 0, 0]; });
  }
  return versionP;
}
/** Is the installed git at least `major.minor`? */
export async function gitAtLeast(major, minor) {
  if (process.env.CRUNDI_GIT_PRETEND_VERSION) {
    const [a, b] = process.env.CRUNDI_GIT_PRETEND_VERSION.split('.').map(Number);
    return a > major || (a === major && b >= minor);
  }
  const [a, b] = await gitVersion();
  return a > major || (a === major && b >= minor);
}

// ─── Where a repository is ───

const pathsCache = new Map(); // dir → { at, value }
const PATHS_TTL = 5000;

/**
 * The working copy's top folder, its own git dir and the common git dir (the
 * same for a normal repository; the main repository's for a linked worktree).
 * Absolute, with symlinks resolved. Throws 'not-a-repo'.
 */
export async function repoPaths(dir) {
  checkDir(dir);
  const hit = pathsCache.get(dir);
  if (hit && Date.now() - hit.at < PATHS_TTL) return hit.value;
  let r;
  try {
    r = await git(dir, ['rev-parse', '--show-toplevel', '--absolute-git-dir', '--git-common-dir', '--is-bare-repository'], { timeout: 15000 });
  } catch (e) {
    if (e.code === 'git' && !existsSync(dir)) throw new GitError('not-a-repo', 'That folder does not exist.', e.detail);
    if (e.code === 'not-a-repo' || e.code === 'git') {
      const gone = mainGone(dir);
      if (gone) throw new GitError('main-gone', '', e.detail, { path: gone });
      throw new GitError('not-a-repo', '', e.detail);
    }
    throw e;
  }
  const lines = r.stdout.split(/\r?\n/);
  let top, gitDir, common, bare;
  if (lines[0] === 'true' || lines[0] === 'false') {
    // A bare repository prints no top level.
    [bare, gitDir, common] = [lines[0], lines[1], lines[2]];
    top = null;
  } else {
    [top, gitDir, common, bare] = lines;
  }
  const real = (p) => { try { return realpathSync.native(p); } catch { return resolve(p); } };
  const value = {
    top: top ? real(top) : null,
    gitDir: real(gitDir),
    commonDir: real(isAbsolute(common) ? common : resolve(dir, common)),
    bare: bare === 'true',
  };
  pathsCache.set(dir, { at: Date.now(), value });
  return value;
}

/**
 * A worktree whose main repository is gone: the nearest `.git` at or above `dir` is a file naming a git dir that is
 * not there. → the gone repository's folder (`<repo>` of `<repo>/.git/worktrees/<name>`, else the git dir named),
 * or null. No git: git itself only says "not a git repository".
 */
export function mainGone(dir) {
  let at = resolve(dir);
  for (let i = 0; i < 64; i++) {
    const g = join(at, '.git');
    let st = null;
    try { st = lstatSync(g); } catch { st = null; }
    if (st) {
      if (!st.isFile()) return null;
      let text = '';
      try { text = readFileSync(g, 'utf8'); } catch { return null; }
      const m = text.match(/^gitdir:\s*(.+?)\s*$/m);
      if (!m) return null;
      const gitDir = isAbsolute(m[1]) ? resolve(m[1]) : resolve(at, m[1]);
      if (existsSync(gitDir)) return null;
      const w = gitDir.split(/[\\/]/);
      const k = w.lastIndexOf('worktrees');
      if (k >= 2 && w[k - 1] === '.git') return w.slice(0, k - 1).join(sep) || sep;
      return gitDir;
    }
    const up = dirname(at);
    if (up === at) return null;
    at = up;
  }
  return null;
}

/** The working copy's top folder (all paths the engine gives and takes are relative to it). */
export async function topOf(dir) {
  const p = await repoPaths(dir);
  if (!p.top) throw new GitError('not-a-repo', 'This is a bare repository: it has no working copy.');
  return p.top;
}

// ─── One writing operation at a time per repository ───

const locks = new Map(); // common git dir → tail of the queue
const holding = new Map(); // common dir → { since, what } of the write holding the lock
const lining = new Map(); // dir → tail of the calls still finding their repository

/**
 * Run fn() after every writing operation already queued on this repository
 * (keyed by its common git dir, so a linked worktree queues with its main
 * repository), in the order the calls were made. Reads are not blocked.
 */
export async function withRepoLock(dir, fn, what = '') {
  // Take a place in line at once: finding the common dir takes a git call, and
  // calls made in order must stay in order while they wait for it.
  const before = lining.get(dir) || Promise.resolve();
  let placed;
  const mine = new Promise((r) => { placed = r; });
  const lineTail = before.then(() => mine);
  lining.set(dir, lineTail);
  let commonDir; let release; let tail; let prev;
  try {
    await before;
    ({ commonDir } = await repoPaths(dir));
    prev = locks.get(commonDir) || Promise.resolve();
    const held = new Promise((r) => { release = r; });
    tail = prev.then(() => held);
    locks.set(commonDir, tail);
  } finally {
    placed();
    if (lining.get(dir) === lineTail) lining.delete(dir);
  }
  await prev;
  const mine2 = { since: Date.now(), what };
  holding.set(commonDir, mine2);
  try { return await fn(); } finally {
    if (holding.get(commonDir) === mine2) holding.delete(commonDir);
    release();
    if (locks.get(commonDir) === tail) locks.delete(commonDir);
  }
}

/**
 * The write that has held this repository's lock for more than `ms` (a hook that
 * waits, a long rebase), or null: { since, what }. Stage and commit answer `busy`
 * on it instead of waiting in line behind it.
 */
export async function lockBusy(dir, ms = 2000) {
  const p = await repoPaths(dir).catch(() => null);
  const h = p && holding.get(p.commonDir);
  return h && Date.now() - h.since > ms ? { ...h } : null;
}

// ─── Checking names from outside ───

export function checkDir(dir) {
  if (typeof dir !== 'string' || !dir || !isAbsolute(dir) || dir.includes('\0')) throw new GitError('bad-path', 'The folder must be an absolute path.');
  return dir;
}

/** A hash: 4 to 64 hex digits. */
export function checkHash(h) {
  const s = String(h ?? '');
  if (!/^[0-9a-f]{4,64}$/i.test(s)) throw new GitError('bad-ref', 'That is not a commit id.', s);
  return s.toLowerCase();
}

/**
 * A ref name by git check-ref-format's rules, and never one that git would
 * read as an option. `HEAD` passes. Returns the name.
 */
export function checkRefName(name, { what = 'name' } = {}) {
  const s = String(name ?? '');
  const bad = (why) => { throw new GitError('bad-ref', `That ${what} is not allowed: ${why}.`, s); };
  if (!s) bad('it is empty');
  if (s.startsWith('-')) bad('it starts with "-"');
  if (s === '@') bad('it is "@"');
  if (/[\x00-\x20\x7f~^:?*[\\]/.test(s)) bad('it has a space or one of ~ ^ : ? * [ \\');
  if (s.includes('..')) bad('it has ".."');
  if (s.includes('@{')) bad('it has "@{"');
  if (s.includes('//')) bad('it has "//"');
  if (s.startsWith('/') || s.endsWith('/')) bad('it starts or ends with "/"');
  if (s.endsWith('.')) bad('it ends with "."');
  for (const part of s.split('/')) {
    if (part.startsWith('.')) bad('a part of it starts with "."');
    if (part.endsWith('.lock')) bad('a part of it ends with ".lock"');
  }
  return s;
}

/** A ref name or a hash (what a person can point at in the graph). */
export function checkRev(rev) {
  const s = String(rev ?? '');
  if (/^[0-9a-f]{4,64}$/i.test(s)) return s;
  return checkRefName(s, { what: 'ref' });
}

/**
 * A path from outside, relative to the working copy's top. Refused when it is
 * absolute, has a NUL, or resolves (symlinks included) outside `top`. Returns
 * the clean relative path with '/' separators.
 */
export function checkPath(top, p) {
  const s = String(p ?? '');
  if (!s || s.includes('\0')) throw new GitError('bad-path', 'A path is missing.');
  if (isAbsolute(s) || /^[a-zA-Z]:/.test(s) || s.startsWith('\\')) throw new GitError('bad-path', 'Paths are relative to the repository.', s);
  const abs = resolve(top, s);
  const rel = relative(top, abs);
  if (!rel || rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) {
    if (!rel) return '.';
    throw new GitError('bad-path', '', s);
  }
  // Symlinks: the nearest folder that exists must still be inside the top.
  let realTop;
  try { realTop = realpathSync.native(top); } catch { realTop = top; }
  let probe = dirname(abs);
  while (probe.length > realTop.length && !existsSync(probe)) probe = dirname(probe);
  try {
    const realProbe = realpathSync.native(probe);
    const r = relative(realTop, realProbe);
    if (r === '..' || r.startsWith('..' + sep) || isAbsolute(r)) throw new GitError('bad-path', 'That path leads outside the repository through a link.', s);
  } catch (e) { if (e instanceof GitError) throw e; }
  return rel.split(sep).join('/');
}

/** Paths to literal pathspecs, after `--`. */
export function pathspecs(top, paths) {
  const list = Array.isArray(paths) ? paths : [paths];
  if (!list.length) throw new GitError('bad-path', 'No files given.');
  return list.map((p) => ':(literal)' + checkPath(top, p));
}

/** Is `p` a symlink (lstat), quietly. */
export function isLink(p) { try { return lstatSync(p).isSymbolicLink(); } catch { return false; } }

// ─── Confirm tokens ───

/**
 * A token for what a preview showed: a hash of the operation and every fact
 * the person confirmed. The operation recomputes it and refuses with 'stale'
 * when it differs. Nothing is stored.
 */
export function makeToken(kind, facts) {
  return createHash('sha256').update(kind + '\0' + JSON.stringify(facts)).digest('hex').slice(0, 32);
}

/**
 * The guard every act that loses work goes through: no token is 'confirm' with
 * the preview (the question to ask), a token that is not the preview's own any
 * more is 'stale' with the new preview. The token is worked out again each
 * time from what is there, never stored.
 */
export function confirmed(preview, token) {
  if (!token) throw new GitError('confirm', '', '', { preview });
  if (token !== preview.token) throw new GitError('stale', '', '', { preview });
  return preview;
}

/**
 * A preview: the whole question a client shows before an act that loses work.
 * { act, title, body, note, confirm, danger, token, files, moreFiles, commits, moreCommits, conflicts }
 * At most 20 files and 20 commits; the rest are counted in moreFiles and moreCommits.
 * The token is a hash of `facts` (every fact the person confirms) and the act.
 */
export const PREVIEW_MAX = 20;
export function makePreview(act, { title, body, note = '', confirm, danger = true, files = [], commits = [], conflicts = null, facts, ...more }) {
  const p = {
    act, title, body, note: note || '', confirm, danger,
    token: makeToken(act, facts === undefined ? { files, commits } : facts),
    files: files.slice(0, PREVIEW_MAX), moreFiles: Math.max(0, files.length - PREVIEW_MAX),
    commits: commits.slice(0, PREVIEW_MAX), moreCommits: Math.max(0, commits.length - PREVIEW_MAX),
    conflicts,
    ...more,
  };
  // The whole lists, for the act itself (never sent: not enumerable, so JSON leaves them out).
  Object.defineProperty(p, 'allFiles', { value: files, enumerable: false });
  Object.defineProperty(p, 'allCommits', { value: commits, enumerable: false });
  return p;
}

// ─── Small parsers shared by the modules ───

/** NUL-separated output to its parts, without the empty last one. */
export function splitZ(s) {
  const parts = String(s || '').split('\0');
  if (parts.length && parts[parts.length - 1] === '') parts.pop();
  return parts;
}

/** `--numstat -z` to { path → { add, del, binary, oldPath } }. */
export function parseNumstatZ(raw) {
  const out = new Map();
  const parts = String(raw || '').split('\0');
  for (let i = 0; i < parts.length; i++) {
    const t = parts[i];
    if (!t) continue;
    const m = t.match(/^(\d+|-)\t(\d+|-)\t(.*)$/s);
    if (!m) continue;
    let path = m[3]; let oldPath = null;
    if (path === '') { oldPath = parts[++i]; path = parts[++i]; }
    const binary = m[1] === '-';
    out.set(path, { add: binary ? 0 : +m[1], del: binary ? 0 : +m[2], binary, oldPath });
  }
  return out;
}

export const FS = '\x1f';
export const RS = '\x1e';

/** git's strict ISO date, the same from every version: UTC is Z (git before 2.45 writes +00:00). */
export const isoDate = (d) => String(d || '').trim().replace(/[+-]00:00$/, 'Z');

/** The commit fields every list uses, in git's format, and their parser. */
export const COMMIT_FORMAT = ['%H', '%P', '%an', '%ae', '%aI', '%s', '%cI'].join('%x1f') + '%x1e';
export function parseCommits(raw) {
  const out = [];
  for (const rec of String(raw || '').split(RS)) {
    const t = rec.replace(/^[\r\n]+/, '');
    if (!t) continue;
    const [hash, parents, author, email, date, subject, committed] = t.split(FS);
    if (!/^[0-9a-f]{7,64}$/.test(hash || '')) continue;
    out.push({ hash, short: hash.slice(0, 7), parents: (parents || '').split(' ').filter(Boolean), author: author || '', email: email || '', date: isoDate(date), subject: subject || '', committed: isoDate(committed) });
  }
  return out;
}

/** The commit a rev names, or null. */
export async function resolveCommit(dir, rev) {
  const r = checkRev(rev);
  try {
    const out = await git(dir, ['rev-parse', '--verify', '--quiet', r + '^{commit}'], { ok: [0] });
    return out.stdout.trim() || null;
  } catch { return null; }
}

/** Like resolveCommit, but a rev that names nothing is 'bad-ref'. */
export async function mustCommit(dir, rev) {
  const h = await resolveCommit(dir, rev);
  if (!h) throw new GitError('bad-ref', `"${rev}" is not a branch, tag or commit in this repository.`);
  return h;
}
