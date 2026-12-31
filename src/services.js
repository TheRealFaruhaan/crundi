/**
 * Service process manager.
 *
 * Services are manually registered via service-registry.js — no auto-discovery.
 * This module owns the live-process side: spawning, stopping, log buffering,
 * and memory sampling. The registry is the source of truth for what exists.
 */

import { spawn, exec } from 'child_process';
import { readdirSync as readProcDir, readFileSync as readProcFile, mkdirSync as mkdirSyncFs, statSync } from 'fs';
import { resolve as resolvePath, sep as pathSep, join as joinPath } from 'path';
import { config as crundiConfig } from './config.js';
import { liveByIdentity, cacheRoot, cacheDirOf } from './collaborators.js';
import { collaboratorHidden } from './worktree-roots.js';
import { sandboxStatus, serviceSandboxArgs } from './collab-sandbox.js';

/**
 * A process and every descendant, from /proc. A service runs through a shell
 * (`shell: true`), so its pid is `sh -c …` and the real work — a dev server,
 * `sleep`, a compose client — is a child or grandchild of it.
 */
function processTree(rootPid) {
  const children = new Map();
  let names = [];
  try { names = readProcDir('/proc'); } catch { return [rootPid]; }
  for (const name of names) {
    if (!/^\d+$/.test(name)) continue;
    let stat;
    try { stat = readProcFile(`/proc/${name}/stat`, 'utf8'); } catch { continue; }
    // "pid (comm) state ppid …" — comm may contain spaces or parens.
    const after = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    const ppid = Number(after[1]);
    if (!children.has(ppid)) children.set(ppid, []);
    children.get(ppid).push(Number(name));
  }
  const out = [];
  const queue = [rootPid];
  while (queue.length) {
    const pid = queue.shift();
    if (out.includes(pid)) continue;
    out.push(pid);
    for (const c of children.get(pid) || []) queue.push(c);
  }
  return out;
}

function isAlive(pid) {
  try { process.kill(pid, 0); return true; } catch { return false; }
}

/**
 * Stop a process tree: SIGTERM to all of it, SIGKILL to whatever is still
 * there five seconds later. Collected up front, because once the shell dies
 * its children are re-parented and no longer findable from its pid.
 */
function killTree(rootPid) {
  if (!rootPid) return;
  const pids = processTree(rootPid);
  for (const pid of pids) { try { process.kill(pid, 'SIGTERM'); } catch { /* already gone */ } }
  const t = setTimeout(() => {
    for (const pid of pids) { if (isAlive(pid)) { try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ } } }
  }, 5000);
  if (t.unref) t.unref();
}

/**
 * killTree, waited for: for the server's way out, which exits right after and
 * would take killTree's own SIGKILL timer with it. SIGTERM to the whole tree,
 * SIGKILL to what is left after `ms`, and back once all of it is gone (or a
 * second more has passed).
 */
async function killTreeAndWait(rootPid, ms = 5000) {
  if (!rootPid) return;
  const pids = processTree(rootPid);
  for (const pid of pids) { try { process.kill(pid, 'SIGTERM'); } catch { /* already gone */ } }
  const gone = async (wait) => {
    for (const end = Date.now() + wait; Date.now() < end;) {
      if (!pids.some(isAlive)) return true;
      await new Promise((r) => setTimeout(r, 100));
    }
    return !pids.some(isAlive);
  };
  if (await gone(ms)) return;
  for (const pid of pids) { if (isAlive(pid)) { try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ } } }
  await gone(1000);
}

/** Is this entry's process still actually running, whatever its status says? */
function procAlive(entry) {
  const p = entry && entry.proc;
  return !!(p && p.pid != null && p.exitCode === null && p.signalCode === null && isAlive(p.pid));
}
import { promisify } from 'util';
import {
  listAllRegistered,
  getRegistered,
  deleteRegistered,
} from './service-registry.js';
import { sampleProcessTrees, pushHistory } from './stats.js';
import { parseComposeCommand, sampleComposeServices } from './compose-stats.js';
import {
  startTunnel,
  stopTunnel,
  getTunnelInfo,
  getAllTunnelInfo,
  stopAllTunnels,
} from './tunnel.js';

const execP = promisify(exec);

// key -> ServiceEntry (live process state). Registry holds persistent config.
const running = new Map();

// pid -> bytes / percent, refreshed by sampleUsage() every 3s while services run
const pidMemoryBytes = new Map();
const pidCpuPct = new Map();
// key -> stats, for services whose work happens in containers rather than in
// the process tree Crundi spawned. See compose-stats.js: for `docker compose
// up`, that tree is a log-relaying client and measuring it reports an idle
// service no matter what the containers are doing.
const composeStats = new Map();
// key -> { cpu: number[], mem: number[] } — what the sparklines draw. Keyed by
// service key, not pid, so a restart continues the same trace instead of
// silently starting a new one under a new pid.
const usageHistory = new Map();
let memorySamplerTimer = null;

/**
 * @typedef {Object} ServiceEntry
 * @property {string} key
 * @property {string} alias
 * @property {string} name
 * @property {string} projectPath         — working directory
 * @property {string} command             — raw command string
 * @property {string} stopCommand         — optional custom stop command (empty string = use taskkill)
 * @property {import('child_process').ChildProcess} proc
 * @property {string[]} logs              — last 200 lines
 * @property {Date} startedAt
 * @property {'running'|'stopped'|'crashed'} status
 * @property {number|null} exitCode
 */

/**
 * How a service a collaborator registered is launched: inside a sandbox
 * confined to their worktree (see serviceSandboxArgs in collab-sandbox.js).
 * Refused when their access has ended or the sandbox is not working.
 */
function collaboratorServiceLaunch(reg) {
  if (process.platform !== 'linux') return { ok: false, error: 'Services created by collaborators need the Linux sandbox.' };
  const st = sandboxStatus();
  if (!st.ok) return { ok: false, error: `The collaborator sandbox is not ready: ${(st.problems || []).join('; ') || 'unknown problem'}` };
  // Never a worktree's alias (next-4.md, changed after the plan's review, 7): a collaborator's are the project's.
  if (String(reg.alias || '').includes('@')) return { ok: false, error: 'The collaborator who created this service no longer has access to this project, so it cannot run.' };
  const cwd = resolvePath(reg.cwd);
  const inv = liveByIdentity(reg.createdBy).find(c => c.project === reg.alias
    && (cwd === resolvePath(c.worktreePath) || cwd.startsWith(resolvePath(c.worktreePath) + pathSep)));
  if (!inv) return { ok: false, error: 'The collaborator who created this service no longer has access to this project, so it cannot run.' };
  const cacheDir = cacheDirOf(inv.id);
  try { mkdirSyncFs(cacheDir, { recursive: true }); } catch { /* the sandbox will say */ }
  // The server's home is hidden whole by the sandbox itself; these may be elsewhere.
  // One list (worktree-roots.js): every worktree root, Crundi's own and the factory's too.
  const hide = collaboratorHidden({ projectsDir: crundiConfig.projectsDir, dataDir: crundiConfig.dataDir, cacheRoot: cacheRoot() });
  const launch = serviceSandboxArgs({ worktree: resolvePath(inv.worktreePath), cacheDir, hide, cwd, command: reg.command });
  if (!launch) return { ok: false, error: 'bubblewrap or setpriv is missing, or the folder of this service is gone' };
  const env = scrubbedEnv();
  for (const k of Object.keys(env)) if (/^(CRUNDI_|TELEGRAM_|CLOUDFLARE_)/.test(k)) delete env[k];
  Object.assign(env, {
    XDG_CACHE_HOME: cacheDir,
    npm_config_cache: joinPath(cacheDir, 'npm'),
    YARN_CACHE_FOLDER: joinPath(cacheDir, 'yarn'),
    PIP_CACHE_DIR: joinPath(cacheDir, 'pip'),
  });
  return { ok: true, ...launch, env };
}

function scrubbedEnv() {
  const e = { ...process.env };
  // Strip bot-only vars so the child service uses its own .env
  const strip = [
    'BOT_TOKEN', 'TELEGRAM_BOT_TOKEN', 'ALLOWED_USERNAME',
    'ADMIN_USER_ID', 'FORUM_CHAT_ID',
    'ANTHROPIC_API_KEY', 'CLAUDE_MODEL', 'DEFAULT_MODE',
    'CLAUDE_TIMEOUT', 'PROJECTS_DIR', 'DATA_DIR',
    'CLAUDE_PROJECTS_DIR', 'DOTENV_PATH',
    // Crundi's own credentials: its internal API key, sign-in secrets and the
    // Cloudflare tunnel token. A service is somebody's app (possibly a
    // collaborator's); none of these are its business.
    'CRUNDI_API_KEY', 'CRUNDI_PASSWORD_HASH', 'CRUNDI_TOTP_SECRET', 'CLOUDFLARE_TUNNEL_TOKEN',
  ];
  for (const k of strip) delete e[k];
  // Python buffers stdout when it is not a terminal, so a service like
  // `python3 -m http.server` showed "(no logs)" for as long as it ran.
  if (e.PYTHONUNBUFFERED === undefined) e.PYTHONUNBUFFERED = '1';
  return e;
}

/** Why a service cannot run in this folder, or '' when it can. */
function folderProblem(cwd) {
  const dir = String(cwd || '').trim();
  if (!dir) return 'it has no working folder.';
  let st;
  try { st = statSync(dir); } catch { return `its folder ${dir} is gone.`; }
  if (!st.isDirectory()) return `${dir} is not a folder.`;
  return '';
}

/**
 * Start a registered service by key.
 * @param {string} key — the registry key, e.g. "myproj:web"
 */
export function startService(key) {
  const reg = getRegistered(key);
  if (!reg) return { ok: false, error: `No service registered for "${key}"` };

  const existing = running.get(key);
  if (existing && existing.status === 'running') {
    return { ok: false, error: `${reg.name} is already running` };
  }
  // Its folder gone (a removed worktree, a moved project): say so now. Spawned
  // there, the start answered ok and the service only "crashed" a moment later
  // with a spawn error in its log (F9).
  const gone = folderProblem(reg.cwd);
  if (gone) return { ok: false, error: `${reg.name} cannot start: ${gone}` };
  // Marked stopped but still alive (a stop that never took): clear it first,
  // or the new one fights the old one for its port.
  if (existing && process.platform !== 'win32' && procAlive(existing)) killTree(existing.proc.pid);
  running.delete(key);

  const logs = [];
  let proc;
  // Registered by a collaborator: runs in their sandbox, or not at all.
  const sandboxed = reg.createdBy ? collaboratorServiceLaunch(reg) : null;
  if (sandboxed && !sandboxed.ok) return { ok: false, error: sandboxed.error };
  try {
    proc = sandboxed
      ? spawn(sandboxed.bin, sandboxed.args, { cwd: reg.cwd, env: sandboxed.env, windowsHide: true })
      : spawn(reg.command, [], {
        cwd: reg.cwd,
        env: scrubbedEnv(),
        windowsHide: true,
        shell: true,
      });
  } catch (err) {
    return { ok: false, error: `Failed to spawn: ${err.message}` };
  }

  /** @type {ServiceEntry} */
  const entry = {
    key,
    alias: reg.alias,
    name: reg.name,
    projectPath: reg.cwd,
    command: reg.command,
    stopCommand: reg.stopCommand || '',
    // Registered by a collaborator: sandboxed, and never stopped by running
    // their stop command (which would run outside the sandbox).
    createdBy: reg.createdBy || '',
    proc,
    logs,
    startedAt: new Date(),
    status: 'running',
    exitCode: null,
  };

  const appendLog = (line) => {
    logs.push(line);
    if (logs.length > 200) logs.shift();
  };

  proc.stdout?.on('data', (d) => String(d).split('\n').filter(Boolean).forEach(appendLog));
  proc.stderr?.on('data', (d) => String(d).split('\n').filter(Boolean).forEach(l => appendLog(`[err] ${l}`)));

  proc.on('exit', (code) => {
    // Stopped on request exits by signal (code null); that is not a crash.
    entry.status = code === 0 || entry.stopRequested ? 'stopped' : 'crashed';
    entry.exitCode = code;
    appendLog(`--- process exited with code ${code} ---`);
    if (entry.proc?.pid != null) pidMemoryBytes.delete(entry.proc.pid);
    composeStats.delete(entry.key);
    stopMemorySamplerIfIdle();
    emitServiceUpdate();
  });

  proc.on('error', (err) => {
    entry.status = 'crashed';
    appendLog(`--- spawn error: ${err.message} ---`);
    emitServiceUpdate();
  });

  running.set(key, entry);
  startMemorySampler();
  emitServiceUpdate();

  // Auto-start tunnel only if it's enabled AND a port is set. tunnelEnabled is
  // separate from the port; legacy registrations (no flag) default to on.
  const tunnelOn = reg.tunnelEnabled !== undefined ? reg.tunnelEnabled : (reg.tunnelPort > 0);
  if (tunnelOn && reg.tunnelPort > 0) {
    startTunnel(key, reg.tunnelPort);
  }

  return { ok: true, key, name: reg.name, command: reg.command };
}

/**
 * Stop a running service. Uses stopCommand if set, otherwise taskkill on Windows.
 */
export function stopService(key) {
  const entry = running.get(key);
  if (!entry) return { ok: false, error: `Not running` };
  if (entry.status !== 'running') return { ok: false, error: `Not running (${entry.status})` };

  // Kill tunnel first (if any)
  stopTunnel(key);

  try {
    entry.stopRequested = true;
    if (entry.stopCommand && !entry.createdBy) {
      spawn(entry.stopCommand, [], {
        cwd: entry.projectPath,
        shell: true,
        windowsHide: true,
      });
    } else if (process.platform === 'win32') {
      spawn('taskkill', ['/F', '/T', '/PID', String(entry.proc.pid)], { shell: true, windowsHide: true });
    } else {
      // taskkill does not exist here. Spawning it failed silently, so on Linux
      // Stop marked a service stopped while every process of it kept running —
      // and Delete then removed the registration of a service still alive.
      killTree(entry.proc.pid);
    }
    entry.status = 'stopped';
    entry.exitCode = null;
    emitServiceUpdate();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

export function restartService(key) {
  const reg = getRegistered(key);
  if (!reg) return { ok: false, error: `Not registered` };
  const entry = running.get(key);
  if (entry && entry.status === 'running') stopService(key);
  running.delete(key);
  return startService(key);
}

/**
 * Delete a registered service. Refuses while still running.
 */
export function deleteService(key) {
  const entry = running.get(key);
  if (entry && entry.status === 'running') {
    return { ok: false, error: 'Service is running — stop it before deleting' };
  }
  // Never delete a service out from under a process that is still alive: it
  // would keep running with nothing left in Crundi to stop it.
  if (entry && process.platform !== 'win32' && procAlive(entry)) {
    entry.stopRequested = true;
    killTree(entry.proc.pid);
  }
  running.delete(key);
  const res = deleteRegistered(key);
  if (res.ok) emitServiceUpdate();
  return res;
}

/**
 * Drop a stopped/crashed entry from the live-state map (doesn't touch registry).
 */
export function removeService(key) {
  const entry = running.get(key);
  if (entry && entry.status === 'running') return false;
  running.delete(key);
  emitServiceUpdate();
  return true;
}

export function listServices() {
  return Array.from(running.values());
}

export function getService(key) {
  return running.get(key) || null;
}

export function getServicesForProject(alias) {
  const a = String(alias).toLowerCase();
  const out = [];
  for (const [key, entry] of running) {
    if (entry.alias === a) out.push({ key, ...entry });
  }
  return out;
}

export function getServiceLogs(key, lines = 30) {
  const entry = running.get(key);
  if (!entry) return null;
  return entry.logs.slice(-lines);
}

/**
 * Kill all running services (called on bot shutdown).
 * Awaits each stop command so `docker compose down` etc. actually complete
 * before the bot process exits.
 */
export async function killAllServices() {
  const jobs = [];
  for (const [, entry] of running) {
    if (entry.status !== 'running') continue;

    // A collaborator's service has no stop command of its own (as in stopService): it would run as the server's user.
    const spec = entry.stopCommand && !entry.createdBy
      ? { cmd: entry.stopCommand, args: [], cwd: entry.projectPath, timeoutMs: 20000 }
      : process.platform === 'win32'
        ? { cmd: 'taskkill', args: ['/F', '/T', '/PID', String(entry.proc.pid)], cwd: undefined, timeoutMs: 5000 }
        // taskkill does not exist here: spawning it failed silently, and every
        // service outlived the server's stop (as stopService once did).
        : null;

    jobs.push((spec ? new Promise((resolve) => {
      let child;
      try {
        child = spawn(spec.cmd, spec.args, {
          cwd: spec.cwd,
          shell: true,
          windowsHide: true,
          stdio: 'ignore',
        });
      } catch { resolve(); return; }

      const timer = setTimeout(() => {
        try { child.kill(); } catch { /* ignore */ }
        resolve();
      }, spec.timeoutMs);
      child.once('exit', () => { clearTimeout(timer); resolve(); });
      child.once('error', () => { clearTimeout(timer); resolve(); });
    }) : Promise.resolve())
      // Whatever is still running of it then (no stop command, or one that did not stop it) goes with its tree.
      .then(() => (process.platform !== 'win32' && procAlive(entry) ? killTreeAndWait(entry.proc.pid) : null)));
  }

  if (jobs.length) await Promise.all(jobs);
  stopAllTunnels();
  running.clear();
  if (memorySamplerTimer) { clearInterval(memorySamplerTimer); memorySamplerTimer = null; }
  pidMemoryBytes.clear();
  composeStats.clear();
  emitServiceUpdate();
}

/**
 * Serializable status for every registered service, merged with live state.
 * Registered-but-idle services appear with status='stopped' so the UI and bot
 * can always show the full list regardless of whether anything's running.
 */
export function getAllServiceStatus() {
  const seen = new Set();
  const out = [];
  const tunnelMap = getAllTunnelInfo();

  for (const reg of listAllRegistered()) {
    seen.add(reg.key);
    const entry = running.get(reg.key);
    const tunnel = tunnelMap[reg.key] || null;
    const tunnelEnabled = reg.tunnelEnabled !== undefined ? reg.tunnelEnabled : (reg.tunnelPort > 0);
    if (entry) {
      out.push({ ...toStatus(entry, true), tunnelPort: reg.tunnelPort || 0, tunnelEnabled, tunnel });
    } else {
      out.push({
        key: reg.key,
        alias: reg.alias,
        name: reg.name,
        command: reg.command,
        projectPath: reg.cwd,
        stopCommand: reg.stopCommand || '',
        status: 'stopped',
        exitCode: null,
        startedAt: null,
        logCount: 0,
        pid: null,
        memoryBytes: null,
        cpuPct: null,
        registered: true,
        tunnelPort: reg.tunnelPort || 0,
        tunnelEnabled,
        tunnel,
      });
    }
  }

  // Live entries whose registration has been deleted — still show them so the
  // user can stop them; they'll disappear once stopped and removed.
  for (const [key, entry] of running) {
    if (!seen.has(key)) {
      const tunnel = tunnelMap[key] || null;
      out.push({ ...toStatus(entry, false), tunnelPort: 0, tunnelEnabled: false, tunnel });
    }
  }
  return out;
}

function toStatus(entry, registered) {
  const live = entry.status === 'running' && entry.proc?.pid != null;
  // A compose service is measured by its containers, so its numbers are keyed
  // by service key rather than by pid — the pid belongs to a client that is
  // doing none of the work.
  const comp = live ? composeStats.get(entry.key) : null;
  return {
    key: entry.key,
    alias: entry.alias,
    name: entry.name,
    command: entry.command,
    projectPath: entry.projectPath,
    stopCommand: entry.stopCommand || '',
    status: entry.status,
    exitCode: entry.exitCode,
    startedAt: entry.startedAt?.toISOString() || null,
    logCount: entry.logs.length,
    pid: entry.proc?.pid ?? null,
    // Gated on status, not just on having a pid. The sampled values live until
    // the next tick up to 3s later, so a service stopped a moment ago went on
    // reporting the CPU and memory it had while alive — a stopped service that
    // looks like it is still working is worse than one showing nothing.
    memoryBytes: comp ? comp.rssBytes : (live ? (pidMemoryBytes.get(entry.proc.pid) ?? null) : null),
    cpuPct: comp ? comp.cpuPct : (live ? (pidCpuPct.get(entry.proc.pid) ?? null) : null),
    // Present only for compose services, and then even when it is empty: the
    // difference between "no containers yet" and "not a compose service" is
    // what tells the UI whether a blank reading is expected.
    containers: comp ? comp.containers : null,
    registered,
  };
}

// ─── Usage sampler ───
//
// The tree-walking and the per-platform reading both live in stats.js now.
// This used to shell out to `wmic` unconditionally, so on Linux every sample
// threw, the throw was swallowed, and every service reported no memory at all.

async function sampleUsage() {
  const pidToKey = new Map();
  const composeSpecs = [];
  for (const entry of running.values()) {
    if (entry.status !== 'running' || entry.proc?.pid == null) continue;
    // Which measurement is honest here depends on what the command does. A
    // compose service's process tree contains none of its work, so walking it
    // would report an idle service however busy the containers are.
    const parsed = parseComposeCommand(entry.command);
    if (parsed) {
      composeSpecs.push({
        key: entry.key,
        cwd: entry.projectPath,
        services: parsed.services,
        projectName: parsed.projectName,
      });
    } else {
      pidToKey.set(entry.proc.pid, entry.key);
    }
  }
  if (pidToKey.size === 0 && composeSpecs.length === 0) {
    pidMemoryBytes.clear();
    pidCpuPct.clear();
    composeStats.clear();
    return;
  }

  // Both sides run together. The container read is a handful of file reads on
  // Linux, so this stays as cheap as the tree walk it sits beside.
  const [sample, compose] = await Promise.all([
    pidToKey.size ? sampleProcessTrees([...pidToKey.keys()]) : new Map(),
    composeSpecs.length ? sampleComposeServices(composeSpecs).catch(() => new Map()) : new Map(),
  ]);

  pidMemoryBytes.clear();
  pidCpuPct.clear();
  for (const [pid, v] of sample) {
    pidMemoryBytes.set(pid, v.rssBytes);
    if (v.cpuPct != null) pidCpuPct.set(pid, v.cpuPct);
    const key = pidToKey.get(pid);
    // CPU is a rate and is null until a second sample exists. Holding the whole
    // history back until then keeps the two traces aligned on one time axis.
    if (key && v.cpuPct != null) recordHistory(key, v.cpuPct, v.rssBytes);
  }

  composeStats.clear();
  for (const [key, v] of compose) {
    composeStats.set(key, v);
    if (v.cpuPct != null && v.rssBytes != null) recordHistory(key, v.cpuPct, v.rssBytes);
  }

  emitServiceUpdate();
}

/** Append one aligned point to a service's sparkline history. */
function recordHistory(key, cpuPct, rssBytes) {
  let h = usageHistory.get(key);
  if (!h) { h = { cpu: [], mem: [] }; usageHistory.set(key, h); }
  pushHistory(h.cpu, Math.round(cpuPct * 10) / 10);
  pushHistory(h.mem, rssBytes);
}

/** Rolling CPU/memory history for a service, for the sparklines. */
export function getServiceHistory(key) {
  const h = usageHistory.get(key);
  return h ? { cpu: [...h.cpu], mem: [...h.mem] } : { cpu: [], mem: [] };
}

function startMemorySampler() {
  if (memorySamplerTimer) return;
  sampleUsage().catch(() => {});
  memorySamplerTimer = setInterval(() => { sampleUsage().catch(() => {}); }, 3000);
}

function stopMemorySamplerIfIdle() {
  const anyRunning = Array.from(running.values()).some(e => e.status === 'running');
  if (!anyRunning && memorySamplerTimer) {
    clearInterval(memorySamplerTimer);
    memorySamplerTimer = null;
    pidMemoryBytes.clear();
    pidCpuPct.clear();
  }
}

// Exported so callers that mutate service state *outside* of this module
// (e.g. the MCP register_service tool calling service-registry directly)
// can trigger a parent-process refresh. Internal callers in this file also
// use it; keep it in one place.
export function emitServiceUpdate() {
  if (typeof process.send !== 'function') return;
  try {
    process.send({ type: 'services', data: getAllServiceStatus() });
  } catch { /* channel closed */ }
}
