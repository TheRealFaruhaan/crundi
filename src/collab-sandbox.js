/**
 * collab-sandbox.js — the OS sandbox that confines a collaborator's shell.
 *
 * Permission rules alone do not keep Bash inside a worktree. Verified on this
 * machine: with Bash allowed, a collaborator's Claude wrote, copied and read
 * files in another folder; only paths on the deny list were stopped. Anything
 * that runs code (node, python, npm scripts) has the same reach. So the shell
 * runs inside Claude Code's own sandbox, which on Linux is bubblewrap:
 * writes are confined to the worktree, reads of other projects are refused,
 * and the network is limited to an allowlist.
 *
 * Two things on this box stand between bubblewrap and working, both found by
 * running it, not by reading about it:
 *
 *   1. Crundi runs with the ambient capability to bind low ports, and every
 *      child inherits it. bwrap refuses to run with capabilities it did not
 *      get from setuid: "Unexpected capabilities but not setuid". So a
 *      collaborator's Claude is launched through `setpriv` with inheritable
 *      and ambient capabilities cleared.
 *   2. Ubuntu 24.04 restricts unprivileged user namespaces through AppArmor
 *      (kernel.apparmor_restrict_unprivileged_userns=1): "setting up uid map:
 *      Permission denied". A profile for /usr/bin/bwrap alone lifts that.
 *
 * Collaborator chats refuse to start unless the sandbox actually works, and
 * the settings also carry failIfUnavailable, so the CLI exits rather than run
 * the shell unsandboxed if something changes underneath.
 */
import { spawn, spawnSync } from 'child_process';
import { existsSync, readFileSync, readdirSync, readlinkSync, lstatSync, mkdirSync, realpathSync } from 'fs';
import { homedir } from 'os';
import { basename, dirname, join, resolve as resolvePath, isAbsolute } from 'path';

export const APPARMOR_PROFILE_PATH = '/etc/apparmor.d/bwrap';
export const APPARMOR_PROFILE = [
  '# Added by Crundi for collaborator sandboxing (Claude Code sandbox uses bubblewrap).',
  '# Ubuntu restricts unprivileged user namespaces; this lets bwrap alone create them.',
  'abi <abi/4.0>,',
  'include <tunables/global>',
  '',
  'profile bwrap /usr/bin/bwrap flags=(unconfined) {',
  '  userns,',
  '  include if exists <local/bwrap>',
  '}',
  '',
].join('\n');

const CAP_DROP = ['--inh-caps=-all', '--ambient-caps=-all'];
const STATUS_TTL_MS = 60_000;
let cached = null;

function which(bin) {
  const r = spawnSync('sh', ['-c', `command -v ${bin}`], { encoding: 'utf8', timeout: 5000 });
  return r.status === 0 ? String(r.stdout || '').trim() : '';
}

function canSudo() {
  const r = spawnSync('sudo', ['-n', 'true'], { timeout: 5000 });
  return r.status === 0;
}

/**
 * How to launch a collaborator's Claude with capabilities dropped.
 * @returns {{bin:string, prefix:string[]}|null} null when not needed / not possible
 */
export function capDropLauncher() {
  if (process.platform !== 'linux') return null;
  const setpriv = which('setpriv');
  return setpriv ? { bin: setpriv, prefix: [...CAP_DROP] } : null;
}

function computeStatus() {
  if (process.platform !== 'linux') {
    return {
      ok: false, supported: false, works: false,
      problems: [`Collaborator sandboxing needs Linux (bubblewrap). This machine runs ${process.platform}.`],
      canAutoFix: false,
    };
  }
  const bwrap = which('bwrap');
  const socat = which('socat');
  const setpriv = which('setpriv');
  const problems = [];
  if (!bwrap) problems.push('bubblewrap is not installed');
  if (!socat) problems.push('socat is not installed');
  if (!setpriv) problems.push('setpriv (util-linux) is not installed');

  let apparmorRestricted = false;
  try {
    apparmorRestricted = readFileSync('/proc/sys/kernel/apparmor_restrict_unprivileged_userns', 'utf8').trim() === '1';
  } catch { /* not an AppArmor kernel */ }
  const profileInstalled = existsSync(APPARMOR_PROFILE_PATH);

  // The only test that means anything is starting one, exactly the way a
  // collaborator's chat will: capabilities dropped, every namespace unshared.
  let works = false;
  let testError = '';
  if (bwrap && setpriv) {
    const r = spawnSync(setpriv, [...CAP_DROP, bwrap, '--ro-bind', '/', '/', '--dev', '/dev', '--proc', '/proc', '--unshare-all', 'true'],
      { encoding: 'utf8', timeout: 10_000 });
    works = r.status === 0;
    if (!works) {
      testError = String(r.stderr || (r.error && r.error.message) || `exit ${r.status}`).trim().slice(0, 300);
      if (apparmorRestricted && !profileInstalled) {
        problems.push('Ubuntu blocks the user namespaces bubblewrap needs (no AppArmor profile for bwrap)');
      } else {
        problems.push(`bubblewrap could not start a sandbox: ${testError}`);
      }
    }
  }
  const ok = works && problems.length === 0;
  return {
    ok, supported: true, works, bwrap: !!bwrap, socat: !!socat, setpriv: !!setpriv,
    apparmorRestricted, profileInstalled, problems, testError,
    canAutoFix: !ok && canSudo(),
  };
}

/** Is the collaborator sandbox usable on this machine? Cached for a minute. */
export function sandboxStatus({ force = false } = {}) {
  if (!force && cached && Date.now() - cached.at < STATUS_TTL_MS) return cached.value;
  const value = computeStatus();
  cached = { at: Date.now(), value };
  return value;
}

/** Run a command without blocking the event loop — apt can take minutes. */
function runAsync(cmd, args, { input = null, timeoutMs = 60_000 } = {}) {
  return new Promise((resolveRun) => {
    let out = '';
    let err = '';
    let child;
    try { child = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'pipe'] }); }
    catch (e) { resolveRun({ status: -1, stdout: '', stderr: e.message }); return; }
    const timer = setTimeout(() => { try { child.kill(); } catch { /* gone */ } }, timeoutMs);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { err += e.message; });
    child.on('close', (code) => { clearTimeout(timer); resolveRun({ status: code, stdout: out, stderr: err }); });
    if (input !== null) child.stdin.end(input); else child.stdin.end();
  });
}

let setupRunning = null;

/**
 * Install what the sandbox needs. Uses sudo, so only ever run on the owner's
 * explicit request from the Info tab. Concurrent calls share one run.
 */
export function setupSandbox() {
  if (!setupRunning) setupRunning = doSetup().finally(() => { setupRunning = null; });
  return setupRunning;
}

async function doSetup() {
  const log = [];
  let st = sandboxStatus({ force: true });
  if (st.ok) return { ok: true, status: st, log: ['Already set up.'] };
  if (!st.supported) return { ok: false, status: st, log, error: st.problems.join('; ') };
  if (!canSudo()) {
    return {
      ok: false, status: st, log,
      error: 'Setting this up needs passwordless sudo. On the server run: sudo apt-get install -y bubblewrap socat',
    };
  }
  if (!st.bwrap || !st.socat) {
    log.push('Installed bubblewrap and socat.');
    const r = await runAsync('sudo', ['-n', 'env', 'DEBIAN_FRONTEND=noninteractive', 'apt-get', 'install', '-y', 'bubblewrap', 'socat'],
      { timeoutMs: 300_000 });
    if (r.status !== 0) {
      const err = String(r.stderr || '').trim().split('\n').slice(-3).join(' ');
      return { ok: false, status: sandboxStatus({ force: true }), log: [], error: `apt-get failed: ${err}` };
    }
    st = sandboxStatus({ force: true });
  }
  if (!st.works && st.apparmorRestricted) {
    const w = await runAsync('sudo', ['-n', 'tee', APPARMOR_PROFILE_PATH], { input: APPARMOR_PROFILE, timeoutMs: 10_000 });
    if (w.status !== 0) return { ok: false, status: st, log, error: `Could not write the AppArmor profile: ${String(w.stderr || '').trim()}` };
    const l = await runAsync('sudo', ['-n', 'apparmor_parser', '-r', APPARMOR_PROFILE_PATH], { timeoutMs: 30_000 });
    if (l.status !== 0) return { ok: false, status: st, log, error: `Could not load the AppArmor profile: ${String(l.stderr || '').trim()}` };
    log.push(`Added an AppArmor profile for bwrap at ${APPARMOR_PROFILE_PATH}.`);
    st = sandboxStatus({ force: true });
  }
  return { ok: st.ok, status: st, log, error: st.ok ? '' : st.problems.join('; ') };
}

/**
 * A worktree keeps its git data in the main repository: `<root>/.git` is a
 * file pointing at `<repo>/.git/worktrees/<name>`, which names the shared
 * common dir. The sandbox has to let git reach exactly those, and no more.
 *
 * @returns {{gitDir:string, commonDir:string}|null}
 */
export function worktreeGitPaths(root) {
  try {
    const dotGit = join(root, '.git');
    const raw = readFileSync(dotGit, 'utf8');
    const m = raw.match(/^gitdir:\s*(.+)\s*$/m);
    if (!m) return null;
    const gitDir = isAbsolute(m[1]) ? m[1] : resolvePath(root, m[1]);
    let commonDir = resolvePath(gitDir, '..', '..');
    try {
      const c = readFileSync(join(gitDir, 'commondir'), 'utf8').trim();
      if (c) commonDir = isAbsolute(c) ? c : resolvePath(gitDir, c);
    } catch { /* older git: two levels up */ }
    return { gitDir, commonDir };
  } catch { return null; }
}

// ─── What the sandboxes hide, and what comes back ───
//
// A read-only `/` still has every unix socket on it, and connecting to one is not a write: /run/docker.sock alone
// is the whole machine. So the folders where the machine's services listen are empty, and a socket left anywhere
// else is covered. (An abstract socket has no file; it belongs to the network, which a service shares.)

const RUN_DIRS = ['/run', '/var/run'];
/** Version managers: programs their folder on PATH needs, and no credentials (uv keeps some beside its own). */
const TOOL_HOMES = ['.nvm', '.volta', '.fnm', '.asdf', '.pyenv', '.rbenv', '.rustup', '.bun', '.deno',
  '.local/share/fnm', '.local/share/mise', '.local/share/pnpm', '.local/share/uv/python', '.local/share/uv/tools',
  '.local/share/pipx', '.local/pipx', '.sdkman/candidates'];

/** Where a language says its own installation is (a JDK's conf and lib are not beside its bin on PATH alone). */
const TOOL_VARS = ['JAVA_HOME', 'GOROOT', 'DOTNET_ROOT', 'ANDROID_HOME', 'ANDROID_SDK_ROOT'];
/** Git's own settings, as the owner has them. */
const GIT_FILES = ['.gitconfig', '.config/git/config', '.config/git/ignore', '.config/git/attributes'];

const inside = (d, dirs) => dirs.some((g) => d === g || d.startsWith(g + '/'));

/** The server's home as it really is: a mount cannot be made through a link. */
function realHome(env) {
  const home = String(env.HOME || homedir());
  try { return realpathSync(home); } catch { return home; }
}

/** The run folders that are folders of their own (/var/run is usually a link to /run). */
function realRunDirs(dirs = RUN_DIRS) {
  return dirs.filter((d) => { try { return lstatSync(d).isDirectory(); } catch { return false; } });
}

/** These folders as they really are, once each, the outer one first: one hidden inside another is made anew, empty. */
function hiddenDirs(dirs) {
  return [...new Set(dirs.filter((d) => d && existsSync(d)).map((d) => realpathSync(d)).filter((d) => d !== '/'))]
    .sort((x, y) => x.length - y.length);
}

/** The folders of PATH that were hidden with the home or /run, with the packages installed beside them, and the installations TOOL_VARS name; never one inside `closed`. */
function pathBack(env, home, gone, closed) {
  const back = [];
  const hidden = (p) => {
    let d = isAbsolute(p || '') ? resolvePath(p) : '';
    if (d && env.HOME && inside(d, [resolvePath(env.HOME)])) d = join(home, d.slice(resolvePath(env.HOME).length)); // a home that is a link
    // Not a folder that holds a hidden one either: that would bring the hidden one back with it.
    return d && inside(d, gone) && !gone.some((g) => inside(g, [d])) && !inside(d, closed) && !closed.some((c) => inside(c, [d])) ? d : '';
  };
  for (const v of TOOL_VARS) { const d = hidden(env[v]); if (d) back.push(d); }
  for (const p of String(env.PATH || '').split(':')) {
    const d = hidden(p);
    if (!d) continue;
    const lib = join(d, '..', 'lib');
    back.push(d, join(lib, 'node_modules')); // a node of the user's own
    try { for (const n of readdirSync(lib)) if (/^python\d/.test(n)) back.push(join(lib, n)); } catch { /* none */ }
  }
  return back.filter((d) => existsSync(d));
}

/**
 * The programs of the server's home, for a sandbox that hides the home whole: PATH's folders with their packages, the
 * version managers, what TOOL_VARS name, and git's settings when asked. One list for the services, git and the chats.
 */
function homeBack(env, home, gone, closed, { managers = true, git = false } = {}) {
  const at = [...(managers ? TOOL_HOMES : []), ...(git ? GIT_FILES : [])].map((d) => join(home, d));
  return [...new Set([...at.filter((d) => existsSync(d)), ...pathBack(env, home, gone, closed)])];
}

/**
 * What a collaborator's chat may still read of the server's home (access-policy.js denies the home itself). `closed`:
 * folders in it that stay shut whatever PATH says.
 */
export function chatHomeRead({ env = process.env, closed = [] } = {}) {
  const home = realHome(env);
  const shut = [...closed, ...['.claude', '.ssh', '.config', '.cache', '.npm', '.aws', '.docker', '.gnupg'].map((d) => join(home, d))];
  return homeBack(env, home, [home], hiddenDirs(shut), { git: true });
}

/** /etc/resolv.conf is often a link into /run (systemd-resolved): that one file back, wherever its links pass a hidden folder. */
function resolvBack(gone) {
  const out = [];
  try {
    const real = realpathSync('/etc/resolv.conf');
    let at = '/etc/resolv.conf';
    for (let i = 0; i < 8 && lstatSync(at).isSymbolicLink(); i++) {
      at = resolvePath(dirname(at), readlinkSync(at));
      const there = join(realpathSync(dirname(at)), basename(at));
      if (inside(there, gone)) { out.push('--ro-bind', real, there); break; }
    }
  } catch { /* no resolver file: nothing to bring back */ }
  return out;
}

/** Cover the unix sockets this machine listens on outside the hidden folders (an LXD or MySQL one under /var). */
function coverSockets(gone, own) {
  const out = [];
  let rows = [];
  try { rows = readFileSync('/proc/net/unix', 'utf8').split('\n'); } catch { /* not there: nothing to go by */ }
  const seen = new Set();
  for (const row of rows) {
    const at = row.indexOf(' /');
    if (at < 0) continue;
    let path = row.slice(at + 1);
    if (seen.has(path) || inside(path, gone)) continue;
    seen.add(path);
    try {
      path = join(realpathSync(dirname(path)), basename(path));
      if (!inside(path, gone) && !inside(path, own) && lstatSync(path).isSocket()) out.push('--ro-bind', '/dev/null', path);
    } catch { /* gone, or not ours to reach either */ }
  }
  return out;
}

/**
 * Launch arguments for a service a collaborator registered.
 *
 * A service runs as the server user, outside their chat's sandbox — and
 * approving `npm run dev` really approves whatever their package.json and
 * dependencies run. So it gets a sandbox of its own:
 *
 *   - everything read-only; their worktree and package cache writable; a
 *     private /tmp
 *   - the server's home whole, the owner's projects, every worktree and cache
 *     and Crundi's data replaced by empty directories; back come the folders
 *     of PATH and the version managers they need
 *   - /run empty and other unix sockets covered (Docker's is the whole
 *     machine), with the resolver's file back so names still resolve
 *   - its own pid namespace, so it cannot read other processes' environments
 *     (Crundi's included) through /proc
 *   - the NETWORK IS SHARED on purpose: a dev server must bind a local port
 *     that forwards and tunnels can reach. With it go the ports other things
 *     listen on here, and abstract unix sockets, which no mount can cover
 *
 * @returns {{bin:string, args:string[]}|null} null when bwrap/setpriv are missing
 */
export function serviceSandboxArgs({ worktree, cacheDir = '', hide = [], cwd, command, env = process.env, runDirs = RUN_DIRS }) {
  const setpriv = which('setpriv');
  const bwrap = which('bwrap');
  if (!setpriv || !bwrap || !worktree || !cwd || !existsSync(worktree) || !existsSync(cwd)) return null;
  const home = realHome(env);
  const run = realRunDirs(runDirs);
  const [own, at] = [worktree, cwd].map((d) => realpathSync(d));
  const cache = cacheDir && existsSync(cacheDir) ? realpathSync(cacheDir) : '';
  const args = [...CAP_DROP, bwrap,
    '--ro-bind', '/', '/',
    '--dev', '/dev',
    '--unshare-pid', '--unshare-ipc', '--unshare-uts',
    '--proc', '/proc',
    '--tmpfs', '/tmp', ...run.flatMap((d) => ['--tmpfs', d]),
    '--die-with-parent',
    '--new-session',
  ];
  const closed = hiddenDirs(hide);
  const dirs = hiddenDirs([home, ...hide]);
  for (const d of dirs) args.push('--tmpfs', d);
  const gone = [...dirs, ...run, '/tmp', '/dev', '/proc'];
  for (const d of homeBack(env, home, gone, closed)) args.push('--ro-bind', d, d);
  args.push(...resolvBack(gone), ...coverSockets(gone, [own, cache].filter(Boolean)));
  // Of the repository's records, only theirs (it is read-only here, as `/` is).
  const gp = worktreeGitPaths(own);
  if (gp) args.push(...otherRecordsHidden(gp.commonDir, gp.gitDir, { gone }));
  // Their own folders come back, writable, after anything above them was hidden.
  args.push('--bind', own, own);
  if (cache) args.push('--bind', cache, cache);
  args.push('--chdir', at, 'sh', '-c', command);
  return { bin: setpriv, args };
}

/**
 * Bubblewrap arguments that empty the common dir's `worktrees/` but for `gitDir`, her own record (F5): the other
 * worktrees' records name their folders and branches. `gitDir` comes back writable or read-only as asked; the
 * emptied folder is read-only. Nothing when the common dir is hidden anyway (`gone`), or the record is not in it.
 */
function otherRecordsHidden(commonDir, gitDir, { gone = [], write = false } = {}) {
  if (!commonDir || !gitDir) return [];
  let records, own;
  try { records = realpathSync(join(commonDir, 'worktrees')); own = realpathSync(gitDir); } catch { return []; }
  if (!own.startsWith(records + '/') || inside(records, gone)) return [];
  return ['--tmpfs', records, '--dir', own, write ? '--bind' : '--ro-bind', own, own, '--remount-ro', records];
}

// Where the programs are does not change while the server runs, and a sandbox that worked once goes on working:
// git asks many times a second, and the checks above are synchronous.
let gitTools = null;

/**
 * Launch arguments for a git call in a collaborator's worktree (F183, F226, F227).
 *
 * Git runs what the worktree and its record say: a hook (core.hooksPath inside the repository, as husky sets
 * it), a filter named in .gitattributes, a config of its own. All of that is theirs to write, so the git the
 * server runs for them has the reach of their chat and no more:
 *
 *   - everything read-only; writable are their worktree, its own record, the object store, and the
 *     refs/heads/collab folder. A HEAD they pointed at another branch cannot move that branch
 *   - the server's home, the projects, the worktrees, Crundi's data, /run (the Docker socket) and /tmp are
 *     empty and other unix sockets covered; back come git's own settings and the folders of PATH
 *   - no network, no other process in sight, an environment without the server's secrets
 *
 * @returns {{bin:string, args:string[], env:object}|null} null when there is no working sandbox: the caller
 *   then runs git with hooks and filters off instead
 */
export function gitSandboxArgs({ root, gitDir, commonDir, hide = [], cwd, args = [], env = process.env }) {
  if (process.platform !== 'linux' || !root || !gitDir || !commonDir) return null;
  const at = cwd ? realpathSync(cwd) : root;
  if (at !== root && !at.startsWith(root + '/')) return null; // another folder than theirs: not this sandbox's
  if (!gitTools) {
    if (!sandboxStatus().works) return null;
    gitTools = { setpriv: which('setpriv'), bwrap: which('bwrap') };
  }
  const home = realHome(env);
  const run = realRunDirs();
  const a = [...CAP_DROP, gitTools.bwrap,
    '--ro-bind', '/', '/', '--dev', '/dev',
    '--unshare-pid', '--unshare-ipc', '--unshare-uts', '--unshare-net',
    '--proc', '/proc', '--tmpfs', '/tmp', ...run.flatMap((d) => ['--tmpfs', d]),
    '--die-with-parent', '--new-session',
  ];
  const dirs = hiddenDirs([home, ...hide]);
  for (const d of dirs) a.push('--tmpfs', d);
  const gone = [...dirs, ...run, '/tmp', '/dev', '/proc'];
  for (const f of homeBack(env, home, gone, hiddenDirs(hide), { managers: false, git: true })) a.push('--ro-bind', f, f);
  a.push(...coverSockets(gone, [root, commonDir]));
  a.push('--ro-bind', commonDir, commonDir);
  const hidden = otherRecordsHidden(commonDir, gitDir, { write: true });
  a.push(...hidden);
  a.push('--bind', root, root, ...(hidden.length ? [] : ['--bind', gitDir, gitDir]), '--bind', join(commonDir, 'objects'), join(commonDir, 'objects'));
  for (const d of [join(commonDir, 'refs', 'heads', 'collab'), join(commonDir, 'logs', 'refs', 'heads', 'collab')]) {
    try { mkdirSync(d, { recursive: true }); a.push('--bind', d, d); } catch { /* git will say what it could not write */ }
  }
  a.push('--chdir', at, 'git', ...args);
  const e = {};
  for (const k of Object.keys(env)) if (/^(PATH|HOME|USER|LOGNAME|LANG|LANGUAGE|LC_\w+|TZ|TERM|PAGER|GIT_(TERMINAL_PROMPT|EDITOR|SEQUENCE_EDITOR|MERGE_AUTOEDIT|PAGER|OPTIONAL_LOCKS|INDEX_FILE|LITERAL_PATHSPECS|(AUTHOR|COMMITTER)_(NAME|EMAIL|DATE)|CONFIG_(NOSYSTEM|GLOBAL|SYSTEM)))$/.test(k)) e[k] = env[k];
  return { bin: gitTools.setpriv, args: a, env: e };
}

/** For tests. */
export function _resetSandboxStatusCache() { cached = null; gitTools = null; }
