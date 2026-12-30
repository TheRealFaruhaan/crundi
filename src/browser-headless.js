/**
 * Headless browser backend for the MCP browser tools.
 *
 * Why this exists: every browser operation used to be gated on Electron, so on
 * a server with no desktop app the tools returned "Browser tools require the
 * Electron desktop app" — even though nothing about fetching a page, clicking a
 * selector or taking a screenshot needs a visible window.
 *
 * This is a FALLBACK, not a replacement. When a desktop app is attached it
 * still handles everything, exactly as before, including the device emulation
 * and visible windows that genuinely do need it. This only takes over when
 * there is no host to ask.
 *
 * It speaks CDP directly rather than pulling in Puppeteer: a browser download is
 * something the install script provisions once rather than something npm drags in
 * on every update. It speaks it over two pipes only this process holds, never a
 * port: a debugging port on loopback asks for no key, and whatever shares the
 * machine's network (a collaborator's service, a page in this very browser) could
 * drive every page in it and read the server's files through file://.
 *
 * The operation contract is deliberately identical to app/main.js's
 * browserIpcHandlers, down to reusing its page snippets verbatim, so both
 * backends answer the same question the same way.
 */

import { spawn } from 'child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, readdirSync } from 'fs';
import { sweepStaleProfiles, sweepLine, socketDirOf, removeSocketDir } from './browser-profile-sweep.js';
import { join, dirname, isAbsolute } from 'path';
import { fileURLToPath } from 'url';
import os from 'os';
import { config } from './config.js';

// How long a Chrome is given to answer for the first time, counted from when spawn() has returned
// (on Windows the spawn itself can hold Node for 14 s while Defender scans the exe). A first start of a
// Chrome just unpacked on Windows took 13.5 s to answer in the VM (next-3.md, H), so it gets 90 s
// there; elsewhere one answers in a second or exits at once. CRUNDI_CHROME_START_MS: the tests' own.
const LAUNCH_TIMEOUT_MS = parseInt(process.env.CRUNDI_CHROME_START_MS || '', 10) > 0
  ? parseInt(process.env.CRUNDI_CHROME_START_MS, 10)
  : process.platform === 'win32' ? 90000 : 20000;
// How long a command is given. Read at each command, so a test can make it short for one part of it.
const cmdTimeoutMs = () => parseInt(process.env.CRUNDI_CDP_TIMEOUT_MS || '', 10) > 0
  ? parseInt(process.env.CRUNDI_CDP_TIMEOUT_MS, 10) : 30000;
const LOAD_GRACE_MS = 15000;
const MAX_CONSOLE = 500;
const MAX_NETWORK = 1000;

// ─── Finding a browser ───

// Where the platform's Chrome-for-Testing build keeps its executable.
const CHROME_LEAVES = process.platform === 'win32'
  ? [join('chrome-win64', 'chrome.exe'), join('chrome-headless-shell-win64', 'chrome-headless-shell.exe')]
  : process.platform === 'darwin'
    ? [join('chrome-mac-x64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing')]
    : [join('chrome-linux64', 'chrome'), join('chrome-headless-shell-linux64', 'chrome-headless-shell')];

// The app's own root, so a bundled browser is found when the server is run
// straight out of the release archive. The Windows server ships as a zip you
// extract and start — there is no installer to copy anything into place.
const appRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Newest versioned subdirectory of a Chrome-for-Testing style cache.
 * Deliberately prefix-agnostic: the directories are named per platform
 * (linux-<ver>, win-<ver>), and filtering for one of them is how this would
 * silently find nothing on the other.
 */
function newestIn(dir, leaf) {
  try {
    const names = readdirSync(dir).sort();
    for (let i = names.length - 1; i >= 0; i--) {
      const p = join(dir, names[i], leaf);
      if (existsSync(p)) return p;
    }
  } catch { /* not there */ }
  return '';
}

/**
 * Where to find a browser, best first.
 *
 * Crundi's own copy wins over everything: the caches below belong to other
 * projects, and the Info tab now offers a button that deletes them. Depending
 * on someone else's cache would mean shipping a feature that another feature
 * can break.
 */
export function findChrome() {
  const fromEnv = process.env.CRUNDI_CHROME || '';
  if (fromEnv && existsSync(fromEnv)) return fromEnv;

  // Installed copy first, then one sitting in the release archive.
  for (const base of [join(config.dataDir, 'chrome'), join(appRoot, 'chrome')]) {
    for (const leaf of CHROME_LEAVES) {
      const found = newestIn(base, leaf);
      if (found) return found;
    }
    for (const name of ['chrome.exe', 'chrome']) {
      const p = join(base, name);
      if (existsSync(p)) return p;
    }
  }

  const system = process.platform === 'win32'
    ? [
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    ]
    : process.platform === 'darwin'
      ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        '/Applications/Chromium.app/Contents/MacOS/Chromium']
      : ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable',
        '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium'];
  for (const p of system) if (existsSync(p)) return p;

  // Last resort: a cache another tool downloaded.
  const home = os.homedir();
  for (const [dir, leaf] of [
    [join(home, '.cache/puppeteer/chrome'), CHROME_LEAVES[0]],
    [join(home, '.cache/puppeteer/chrome-headless-shell'), CHROME_LEAVES[1] || CHROME_LEAVES[0]],
  ]) {
    const found = newestIn(dir, leaf);
    if (found) return found;
  }
  return '';
}

// CRUNDI_NO_CHROME=1: as if none were here. The Windows release check sets it while a real Chrome
// does not start on its runner (the UI suites then say SKIP, NOT verified, and run on Linux instead).
export function isSupported() { return process.env.CRUNDI_NO_CHROME !== '1' && !!findChrome(); }

// ─── CDP plumbing ───

let browserProc = null;
let browserLink = null;           // the two pipes: { open, send, close }
let profileDir = '';
let launching = null;
// The start in progress: { proc, dir, stopped, wake }. Its Chrome is known from the moment it is
// spawned, on both tries, so a stop in the seconds before it answers stops that Chrome too.
let starting = null;
let nextId = 1;
const pending = new Map();          // command id -> {resolve, reject, timer}
const sessionHandlers = new Map();  // sessionId -> (method, params) => void
let sandboxDisabled = false;

/** Whether the sandbox had to be turned off to start. Surfaced, never hidden. */
export function sandboxStatus() {
  return { running: !!browserProc, sandboxDisabled };
}

/** One command. untimed: no limit of its own (the first one, which the start's own limit bounds). */
function cdpSend(method, params = {}, sessionId, { untimed = false } = {}) {
  return new Promise((resolve, reject) => {
    if (!browserLink || !browserLink.open) return reject(new Error('The browser is not running'));
    const id = nextId++;
    const timer = untimed ? null : setTimeout(() => {
      pending.delete(id);
      reject(new Error(method + ' timed out'));
    }, cmdTimeoutMs());
    pending.set(id, { resolve, reject, timer });
    const msg = { id, method, params };
    if (sessionId) msg.sessionId = sessionId;
    try { browserLink.send(JSON.stringify(msg)); }
    catch (err) { pending.delete(id); clearTimeout(timer); reject(err); }
  });
}

function onCdpMessage(raw) {
  let msg;
  try { msg = JSON.parse(raw); } catch { return; }
  if (msg.id && pending.has(msg.id)) {
    const entry = pending.get(msg.id);
    pending.delete(msg.id);
    clearTimeout(entry.timer);
    if (msg.error) entry.reject(new Error(msg.error.message || 'CDP error'));
    else entry.resolve(msg.result || {});
    return;
  }
  if (msg.method && msg.sessionId) {
    const handler = sessionHandlers.get(msg.sessionId);
    if (handler) handler(msg.method, msg.params || {});
  }
}

/**
 * Chrome's end of --remote-debugging-pipe: it reads commands on fd 3 and writes answers on fd 4, each one JSON text
 * ended by a zero byte. A closed pipe ends the browser, so one is never left running after a server that was killed.
 */
function linkTo(proc) {
  const [, , , toChrome, fromChrome] = proc.stdio;
  const link = {
    open: true,
    send(text) { toChrome.write(text + '\0'); },
    close() { link.open = false; try { toChrome.end(); } catch { /* gone */ } },
  };
  let parts = [];   // of a message still coming: a picture of a page is several megabytes
  fromChrome.on('data', (chunk) => {
    let from = 0;
    for (let at = chunk.indexOf(0); at >= 0; at = chunk.indexOf(0, from)) {
      parts.push(chunk.subarray(from, at));
      onCdpMessage(Buffer.concat(parts).toString('utf8'));
      parts = [];
      from = at + 1;
    }
    if (from < chunk.length) parts.push(chunk.subarray(from));
  });
  const over = () => { link.open = false; if (browserLink === link) browserLink = null; };
  for (const pipe of [toChrome, fromChrome]) { pipe.on('error', over); pipe.on('close', over); }
  return link;
}

const STDERR_TAIL = 4000;

/**
 * The environment Chrome is started with. On Windows it finds its app-data folders through USERPROFILE
 * (the shell's known folders, %USERPROFILE%\AppData\Local): with a USERPROFILE that has none (a test's
 * temporary home, as every suite sets it), branded Chrome cannot work out its default profile, takes ours
 * for it and refuses its pipe ("DevTools remote debugging requires a non-default data directory"), so it
 * never answers (the VM, 30 Dec: every page of test-tabs-ui; GitHub's runner has branded Chrome). Such a
 * Chrome gets a home of its own inside its profile folder, with those two folders, gone with it.
 */
function chromeEnv(dir) {
  if (process.platform !== 'win32') return process.env;
  const up = process.env.USERPROFILE || '';
  if (up && existsSync(join(up, 'AppData', 'Local')) && existsSync(join(up, 'AppData', 'Roaming'))) return process.env;
  const home = join(dir, 'home');
  const local = join(home, 'AppData', 'Local');
  const roaming = join(home, 'AppData', 'Roaming');
  mkdirSync(local, { recursive: true });
  mkdirSync(roaming, { recursive: true });
  return { ...process.env, USERPROFILE: home, LOCALAPPDATA: local, APPDATA: roaming };
}

function spawnChrome(bin, dir, noSandbox) {
  // Never without a folder of its own: an empty --user-data-dir is Chrome's default profile (the
  // user's own), and a relative one lands in the server's working folder.
  if (!dir || !isAbsolute(dir)) throw new Error('Chrome is never started without a profile folder of its own');
  const args = [
    '--headless=new',
    '--disable-gpu',
    '--remote-debugging-pipe',
    '--user-data-dir=' + dir,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-dev-shm-usage',
    '--disable-background-networking',
    '--disable-extensions',
    '--mute-audio',
    // Every frame and window, which the page's own block (LINK_LOCAL) does not reach.
    '--host-resolver-rules=' + ['169.254.*', '[fe80:*]', '[fd00:ec2:*]', 'metadata.google.internal'].map((h) => `MAP ${h} ~NOTFOUND`).join(', '),
    'about:blank',
  ];
  if (noSandbox) args.unshift('--no-sandbox');
  // stderr is read all along, its end kept: it is what says why a Chrome did not start, and a
  // pipe nobody reads fills and holds the Chrome writing to it.
  const proc = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'], detached: false, env: chromeEnv(dir) });
  let tail = '';
  proc.stderr?.on('data', (chunk) => { tail = (tail + chunk.toString('utf8')).slice(-STDERR_TAIL); });
  proc.stderr?.on('error', () => { /* gone with it */ });
  proc.stderrTail = () => tail;
  proc.on('error', (err) => { proc.spawnError = err; /* it did not start: startChrome sees no answer */ });
  return proc;
}

/** Has it ended? */
const ended = (proc) => !proc || proc.exitCode !== null || proc.signalCode !== null || (!proc.pid && !!proc.spawnError);

/** Wait at most ms for it to end. true when it has. */
function waitExit(proc, ms) {
  if (ended(proc)) return Promise.resolve(true);
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(false), ms);
    proc.once('exit', () => { clearTimeout(t); resolve(true); });
  });
}

/**
 * Windows: end the whole tree of a Chrome, at once. proc.kill() there ends chrome.exe alone, and its
 * helpers (crashpad, the GPU and network services, renderers) are found by their parent only while it
 * is alive: so they go first, with it. Never throws; resolves when taskkill is done.
 */
function killTree(pid) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'), ['/T', '/F', '/PID', String(pid)], { stdio: 'ignore', windowsHide: true });
    } catch { resolve(); return; }
    const t = setTimeout(resolve, 5000);
    child.once('error', () => { clearTimeout(t); resolve(); });
    child.once('exit', () => { clearTimeout(t); resolve(); });
  });
}

/** Stop one Chrome and wait for it: asked first, then killed (on Windows, its whole tree at once). Never throws. */
async function stopChrome(proc, askMs = 3000) {
  if (ended(proc)) return;
  if (process.platform === 'win32' && proc.pid) {
    await killTree(proc.pid);
    if (await waitExit(proc, 2000)) return;
  }
  try { proc.kill(); } catch { /* already gone */ }
  if (await waitExit(proc, askMs)) return;
  try { proc.kill('SIGKILL'); } catch { /* already gone */ }
  await waitExit(proc, 2000);
}

/** Why a Chrome did not come up, for the error: how it ended and the end of its stderr. */
async function whyNotUp(proc, { timedOut = false, exited = true, answer = null } = {}) {
  // What it wrote last comes in after its exit: its stderr is waited for, briefly (a helper of it may hold it open).
  if (proc.stderr && !proc.stderr.destroyed && !proc.stderr.readableEnded) {
    await new Promise((resolve) => { const t = setTimeout(resolve, 500); proc.stderr.once('close', () => { clearTimeout(t); resolve(); }); });
  }
  const how = proc.spawnError ? `it could not be run (${proc.spawnError.message})`
    : timedOut ? `it did not answer within ${secs(LAUNCH_TIMEOUT_MS)} s, and was still running: it was stopped`
      : !exited ? `it did not answer${answer ? ` (${answer.message})` : ''}, and was still running: it was stopped`
      : proc.exitCode !== null ? `it exited with code ${proc.exitCode} before it answered`
        : proc.signalCode ? `it was ended by ${proc.signalCode} before it answered` : 'it did not answer';
  const said = String(proc.stderrTail?.() || '').trim().split(/\r?\n/).slice(-6).join(' | ').slice(-600);
  return said ? `${how}; its last output: ${said}` : how;
}

const secs = (ms) => String(Math.round(ms / 100) / 10);

/** The error a start that was stopped ends with. */
const stoppedError = () => new Error('The browser was stopped while it was starting');

/** Start it and wait for its first answer, or for a stop. up false when it did not come up. */
async function startChrome(bin, run, noSandbox) {
  const proc = spawnChrome(bin, run.dir, noSandbox);
  run.proc = proc;
  if (!proc.pid) return { proc, up: false, exited: true, why: await whyNotUp(proc) };
  // (spawn() is synchronous: the limit below counts from its return, however long it held Node.)
  browserLink = linkTo(proc);
  let timer = null;
  let timedOut = false;
  let answer = null;
  // The first question has no limit of its own: the start's limit is the one (a command's 30 s cut a cold
  // Windows start short, and its rejection read as an exit, so the second try without the sandbox followed).
  const up = await Promise.race([
    cdpSend('Browser.getVersion', {}, undefined, { untimed: true }).then(() => true, (err) => { answer = err; return false; }),
    new Promise((r) => {
      proc.once('exit', () => r(false));
      timer = setTimeout(() => { timedOut = true; r(false); }, LAUNCH_TIMEOUT_MS);
      run.wake = () => r(false);
    }),
  ]);
  clearTimeout(timer);
  run.wake = null;
  if (!up || run.stopped) { browserLink?.close(); browserLink = null; dropPending(run.stopped ? 'The browser was stopped' : 'The browser did not start'); }
  if (up || run.stopped) return { proc, up };
  // Not up. Only a Chrome that exited by itself is one its sandbox may have stopped: that is what decides a
  // second try. (Its link closes just before its exit is seen, so the exit is given a moment.)
  if (!timedOut) await waitExit(proc, 2000);
  const exited = ended(proc);
  // It is stopped here (a hung one does not end by itself), so how it ended can be told.
  await stopChrome(proc, 0);
  return { proc, up, exited, timedOut, why: await whyNotUp(proc, { timedOut, exited, answer }) };
}

/** Nobody is left to answer these. */
function dropPending(why) {
  for (const [, p] of pending) { clearTimeout(p.timer); p.reject(new Error(why)); }
  pending.clear();
}

/**
 * Start the browser, once, shared by every open page.
 *
 * The sandbox is kept on wherever possible. Ubuntu 24.04 restricts the
 * unprivileged user namespaces it depends on, which the install script fixes
 * with an AppArmor profile; if that has not been done, this falls back to
 * --no-sandbox rather than refusing to work, and says so through
 * sandboxStatus() instead of degrading quietly.
 */
async function ensureBrowser() {
  if (launching) return launching;
  if (browserProc && browserLink && browserLink.open) return;

  launching = (async () => {
    const bin = findChrome();
    if (!bin) throw new Error('No Chrome found. Run the Crundi installer to provision one, or set CRUNDI_CHROME.');

    // Profiles of browsers that are not running any more (a server that was
    // killed leaves its own behind) go first: see browser-profile-sweep.js
    // for what makes one stale. It never throws, and never takes long enough
    // to matter beside starting Chrome.
    lastSweepResult = sweepStaleProfiles({ ...(sweepClock ? { now: sweepClock() } : {}) });
    { const line = sweepLine(lastSweepResult); if (line) console.log(line); }
    const dir = mkdtempSync(join(os.tmpdir(), 'crundi-chrome-'));
    profileDir = dir;
    const run = { proc: null, dir, stopped: false, wake: null };
    starting = run;
    let { proc, up, why, timedOut, exited } = await startChrome(bin, run, false);
    if (run.stopped) throw stoppedError();

    // A Chrome that is still running when it has not come up is not one the sandbox stopped: a second,
    // as cold as the first, would only wait as long again (25 Dec: two tries, both out of time).
    if (!up && !exited) {
      await removeProfile(dir);
      if (profileDir === dir) profileDir = '';
      const slow = timedOut ? ' A first start can be slow (on Windows, while Defender scans it).' : '';
      throw new Error(`Chrome did not start: ${why}.${slow} CRUNDI_CHROME names another Chrome.`);
    }

    // It exited before it answered: Linux refuses the sandbox's user namespaces that way, at once. Once more without it.
    if (!up) {
      // (What the first try left in the temp folder for its socket goes with it:
      // the second makes its own, and nothing would point at the first's again.)
      const firstSocket = socketDirOf(dir);
      removeSocketDir(firstSocket);
      if (run.stopped) throw stoppedError();
      const first = why;
      ({ proc, up, why, exited } = await startChrome(bin, run, true));
      if (run.stopped) throw stoppedError();
      if (!up) {
        // Nothing is left of it: neither try, nor the profile.
        await removeProfile(dir);
        if (profileDir === dir) profileDir = '';
        const hint = process.platform === 'linux' && exited ? ' Check its shared libraries are installed.' : '';
        throw new Error(`Chrome would not start: ${first}. Without the sandbox: ${why}.${hint}`);
      }
      sandboxDisabled = true;
    } else {
      sandboxDisabled = false;
    }

    browserProc = proc;
    starting = null;   // up: from here on a stop is a plain one
    const over = () => {
      if (browserProc !== proc) return;   // a later one is running
      browserProc = null;
      browserLink = null;
      dropPending('The browser exited');
    };
    if (proc.exitCode !== null || proc.signalCode !== null) over(); else proc.once('exit', over);
  })().finally(() => { launching = null; starting = null; });

  return launching;
}

// ─── Idle shutdown ───
//
// The browser was started on first use and then never stopped: one screenshot
// left a full Chrome (about 1 GB across its processes) running until Crundi
// itself restarted. Once the last page is closed it is given a minute, in case
// another call follows, and then stopped. The next call starts a fresh one.
const IDLE_SHUTDOWN_MS = Math.max(1000, parseInt(process.env.CRUNDI_CHROME_IDLE_MS || '', 10) || 60_000);
let idleTimer = null;

function armIdleShutdown() {
  clearTimeout(idleTimer);
  idleTimer = null;
  if (pages.size > 0 || !browserProc) return;
  idleTimer = setTimeout(() => {
    idleTimer = null;
    if (pages.size === 0 && !launching) shutdown().catch(() => {});
  }, IDLE_SHUTDOWN_MS);
  idleTimer.unref?.();
}

/** Is the shared browser process running right now? */
export function isRunning() { return !!browserProc; }

/**
 * Remove a profile folder once its Chrome has gone, with the socket folder
 * beside it. Its helper processes (renderers, the crash handler) outlive it
 * by a moment and may still write: removing is tried until the folder is gone.
 */
async function removeProfile(dir) {
  if (!dir) return;
  // Chrome's own folder for its socket, beside the profile in the temp folder: it goes with the profile.
  const socket = socketDirOf(dir);
  for (let i = 0; i < 20; i++) {
    try { rmSync(dir, { recursive: true, force: true }); } catch { /* something in it is still being written */ }
    if (!existsSync(dir)) break;
    await new Promise((r) => setTimeout(r, 150));
  }
  removeSocketDir(socket);
}

/**
 * Stop the shared browser and clean up its profile. Also while it is still
 * starting: that Chrome is stopped and waited for, the start ends with an
 * error that says it was stopped, and it does not go on to its second try.
 */
export async function shutdown() {
  clearTimeout(idleTimer);
  idleTimer = null;
  const run = starting;
  if (run && !run.stopped) { run.stopped = true; run.wake?.(); }
  if (!run) for (const key of [...pages.keys()]) { try { await closePage(key); } catch { /* going away anyway */ } }
  const procs = [...new Set([browserProc, run?.proc].filter(Boolean))];
  const dir = profileDir || run?.dir || '';
  try { browserLink?.close(); } catch { /* ignore */ }
  browserLink = null;
  browserProc = null;
  profileDir = '';
  // The profile goes once the browser has: one that is still on its way
  // out writes into the folder again, and a folder removed under it was
  // left half there (crundi-chrome-* piling up in the temp folder).
  await Promise.all(procs.map((p) => stopChrome(p)));
  // A start that was stopped may have been between its two tries: whatever it spawned is gone too.
  if (run?.proc && !procs.includes(run.proc)) await stopChrome(run.proc);
  await removeProfile(dir);
  if (launching) { try { await launching; } catch { /* it was stopped: said to its caller */ } }
}

/** The running browser's profile folder ('' when none): for the tests, which check it is gone afterwards. */
export function profilePath() { return profileDir; }

// What the sweep before the last start of the browser did (null before the first).
let lastSweepResult = null;
export function lastSweep() { return lastSweepResult; }
// Tests only: the clock the sweep goes by (a folder is stale only once it is old). null: the real one.
let sweepClock = null;
export function setSweepClock(fn) { sweepClock = typeof fn === 'function' ? fn : null; }

/**
 * On the server's way out: stop the browser and remove its profile, within
 * `ms` at most (the server is exiting and must not hang on it). Without this
 * every stop of a server whose browser was open left its profile in the temp
 * folder. What a kill or a crash still leaves is taken by the sweep at the
 * next start of a browser.
 */
export async function stopForExit(ms = 6000) {
  if (!browserProc && !profileDir && !starting) return;
  let timer = null;
  try {
    await Promise.race([shutdown(), new Promise((resolve) => { timer = setTimeout(resolve, ms); })]);
  } catch { /* exiting anyway */ }
  clearTimeout(timer);
}

// ─── Pages ───

const pages = new Map();   // key -> { targetId, sessionId, contextId, consoleLogs, networkEntries, recording }

function page(key) { return pages.get(key) || null; }

/** Console text from a Runtime.consoleAPICalled argument list. */
function argsToText(args) {
  return (args || []).map((a) => {
    if (a.value !== undefined) return typeof a.value === 'string' ? a.value : JSON.stringify(a.value);
    if (a.description) return a.description;
    return a.type || '';
  }).join(' ');
}

// A cloud machine's own data (its keys and start-up script) is handed out at a link-local address to whoever asks from
// it. No page needs it, and one a collaborator opens, or that sends the browser there, must not have it.
const LINK_LOCAL = ['*://169.254.*', '*://[fe80:*', '*://[fd00:ec2:*', '*://metadata.google.internal*'];

function attachEvents(entry) {
  sessionHandlers.set(entry.sessionId, (method, p) => {
    if (method === 'Fetch.requestPaused') {
      cdpSend('Fetch.failRequest', { requestId: p.requestId, errorReason: 'AddressUnreachable' }, entry.sessionId).catch(() => { /* the page is gone */ });
      return;
    }
    if (method === 'Runtime.consoleAPICalled') {
      entry.consoleLogs.push({ time: Date.now(), text: argsToText(p.args) });
      if (entry.consoleLogs.length > MAX_CONSOLE) entry.consoleLogs.shift();
    } else if (method === 'Log.entryAdded') {
      entry.consoleLogs.push({ time: Date.now(), text: String(p.entry?.text || '') });
      if (entry.consoleLogs.length > MAX_CONSOLE) entry.consoleLogs.shift();
    } else if (entry.recording && method === 'Network.requestWillBeSent') {
      // Same field names the Electron backend uses, so callers cannot tell
      // which one answered.
      entry.networkEntries.push({
        id: p.requestId,
        url: p.request?.url || '',
        method: p.request?.method || '',
        resourceType: (p.type || '').toLowerCase(),
        requestHeaders: p.request?.headers || {},
        timestamp: Date.now(),
      });
      if (entry.networkEntries.length > MAX_NETWORK) entry.networkEntries.shift();
    } else if (method === 'Network.responseReceived' && /^\[?(169\.254\.|fe[89ab]|fd00:ec2:|::ffff:(169\.254\.|a9fe:))/i.test(p.response?.remoteIPAddress || '')) {
      // A name that leads to such an address is known only once it has answered: the page goes before it is read.
      cdpSend('Page.navigate', { url: 'about:blank' }, entry.sessionId).catch(() => { /* the page is gone */ });
    } else if (entry.recording && method === 'Network.responseReceived') {
      const e = entry.networkEntries.find((x) => x.id === p.requestId);
      if (e) {
        e.statusCode = p.response?.status;
        e.statusLine = p.response?.statusText || '';
        e.responseHeaders = p.response?.headers || {};
        e.fromCache = !!p.response?.fromDiskCache;
      }
    } else if (entry.recording && (method === 'Network.loadingFinished' || method === 'Network.loadingFailed')) {
      const e = entry.networkEntries.find((x) => x.id === p.requestId);
      if (e) {
        e.completedAt = Date.now();
        if (method === 'Network.loadingFailed') e.error = p.errorText || 'failed';
      }
    }
  });
}

/**
 * Navigate and wait for the page to settle.
 *
 * Resolves on load OR after a grace period rather than hanging: a page that
 * streams forever, or one whose load event never fires, is still a page you
 * want to read, and the desktop backend is equally forgiving here.
 */
async function navigate(entry, url) {
  const target = url || 'about:blank';
  let settled = false;
  const loaded = new Promise((resolve) => {
    const prev = sessionHandlers.get(entry.sessionId);
    sessionHandlers.set(entry.sessionId, (method, p) => {
      prev?.(method, p);
      if (!settled && (method === 'Page.loadEventFired' || method === 'Page.frameStoppedLoading')) {
        settled = true;
        sessionHandlers.set(entry.sessionId, prev);
        resolve();
      }
    });
  });
  const res = await cdpSend('Page.navigate', { url: target }, entry.sessionId);
  if (res.errorText) throw new Error(res.errorText + ' (' + target + ')');
  await Promise.race([loaded, new Promise((r) => setTimeout(r, LOAD_GRACE_MS))]);
  if (!settled) settled = true;
}

async function evaluate(entry, expression, awaitPromise = false) {
  const res = await cdpSend('Runtime.evaluate', {
    expression, returnByValue: true, awaitPromise, userGesture: true,
  }, entry.sessionId);
  if (res.exceptionDetails) {
    const d = res.exceptionDetails;
    throw new Error(d.exception?.description || d.text || 'Script error');
  }
  return res.result?.value;
}

async function currentUrl(entry) {
  try { return await evaluate(entry, 'location.href'); } catch { return ''; }
}

async function closePage(key) {
  const entry = pages.get(key);
  if (!entry) return;
  sessionHandlers.delete(entry.sessionId);
  pages.delete(key);
  try { await cdpSend('Target.closeTarget', { targetId: entry.targetId }); } catch { /* already gone */ }
  try { await cdpSend('Target.disposeBrowserContext', { browserContextId: entry.contextId }); } catch { /* ditto */ }
}

// Touch, pointer and mouse listeners on the element under (x, y) and every
// ancestor up to window — what the page has wired to receive a gesture there.
// Only DevTools can list listeners, hence CDP rather than page script. Kept
// identical in app/main.js and src/browser-headless.js.
async function touchListenersAt(send, x, y) {
  const GROUP = 'crundi-touch';
  const TYPES = /^(touch|pointer|mouse|click|dblclick|contextmenu|wheel|gesture|drag)/;
  try {
    const arr = await send('Runtime.evaluate', {
      objectGroup: GROUP, returnByValue: false,
      expression: `(function(){var a=[],el=document.elementFromPoint(${Math.round(x)},${Math.round(y)});`
        + 'while(el){a.push(el);el=el.parentElement||(el.getRootNode&&el.getRootNode().host)||null;}'
        + 'a.push(document,window);return a;})()',
    });
    if (!arr?.result?.objectId) return [];
    const props = await send('Runtime.getProperties', { objectId: arr.result.objectId, ownProperties: true });
    const items = (props.result || []).filter((p) => /^\d+$/.test(p.name) && p.value?.objectId)
      .sort((a, b) => a.name - b.name);
    const out = [];
    for (const it of items) {
      const res = await send('DOMDebugger.getEventListeners', { objectId: it.value.objectId });
      // Not our own probe's listeners (browser-touch.js names them crundiTouch*).
      const ls = (res.listeners || []).filter((l) => TYPES.test(l.type)
        && !/crundiTouch/.test(String(l.handler?.description || '')));
      if (!ls.length) continue;
      out.push({
        el: it.value.description || it.value.className || '?',
        listeners: ls.map((l) => ({
          type: l.type,
          ...(l.useCapture ? { capture: true } : {}),
          ...(l.passive ? { passive: true } : {}),
          handler: String(l.handler?.description || '').replace(/\s+/g, ' ').slice(0, 120),
        })),
      });
    }
    return out;
  } catch (err) {
    return [{ error: `listeners unavailable: ${err.message}` }];
  } finally {
    send('Runtime.releaseObjectGroup', { objectGroup: GROUP }).catch(() => {});
  }
}

// ─── Operations ───
//
// One entry per message type in app/main.js's browserIpcHandlers, returning the
// same shapes. The page snippets are copied from there verbatim on purpose:
// two implementations of "read this page" that differ subtly is worse than one
// duplicated string.

const ops = {
  async browserOpen(msg) {
    const { key, url, width, height } = msg;
    if (pages.has(key)) return { ok: false, error: 'Browser "' + key + '" already open' };
    if (pages.size >= 20) return { ok: false, error: 'Too many browser instances (max 20)' };

    // A context per page, so cookies and storage do not bleed between them —
    // the headless equivalent of Electron's per-instance session partition.
    const ctx = await cdpSend('Target.createBrowserContext', { disposeOnDetach: false });
    const target = await cdpSend('Target.createTarget', {
      url: 'about:blank', browserContextId: ctx.browserContextId,
      width: width || 1280, height: height || 720,
    });
    const att = await cdpSend('Target.attachToTarget', { targetId: target.targetId, flatten: true });

    const entry = {
      key,
      targetId: target.targetId,
      sessionId: att.sessionId,
      contextId: ctx.browserContextId,
      consoleLogs: [],
      networkEntries: [],
      recording: false,
    };
    attachEvents(entry);
    pages.set(key, entry);

    try {
      await cdpSend('Page.enable', {}, entry.sessionId);
      await cdpSend('Runtime.enable', {}, entry.sessionId);
      // The tests' own (run-checks.mjs sets it): a machine with animations off (Windows Server, so GitHub's
      // runner) asks every page for reduced motion, and what a suite says about motion would depend on it.
      if (process.env.CRUNDI_CHROME_MOTION === '1') {
        await cdpSend('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] }, entry.sessionId);
      }
      await cdpSend('Log.enable', {}, entry.sessionId);
      await cdpSend('Network.enable', {}, entry.sessionId);
      await cdpSend('Fetch.enable', { patterns: LINK_LOCAL.map((urlPattern) => ({ urlPattern })) }, entry.sessionId);
      // `mobile` and `dpr` are for Crundi's own widget renders (widget-render.js):
      // a phone is not a narrow desktop. Touch changes which CSS applies
      // (hover, pointer) and density changes how thin a hairline looks.
      entry.mobile = !!msg.mobile;
      entry.dpr = Math.min(3, Math.max(1, Number(msg.dpr) || 1));
      await cdpSend('Emulation.setDeviceMetricsOverride', {
        width: width || 1280, height: height || 720, deviceScaleFactor: entry.dpr, mobile: entry.mobile,
      }, entry.sessionId);
      if (entry.mobile) {
        await cdpSend('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }, entry.sessionId).catch(() => {});
        await cdpSend('Emulation.setUserAgentOverride', {
          userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
          platform: 'iPhone',
        }, entry.sessionId).catch(() => {});
      }
      // Headless has no one to answer a dialog, so an alert() would block the
      // page forever. Same reasoning as the desktop backend, different lever.
      await cdpSend('Page.setInterceptFileChooserDialog', { enabled: true }, entry.sessionId).catch(() => {});
      await navigate(entry, url);
      return { ok: true };
    } catch (err) {
      await closePage(key);
      return { ok: false, error: err.message };
    }
  },

  async browserClose(msg) {
    if (!pages.has(msg.key)) return { ok: false, error: 'Browser not found' };
    await closePage(msg.key);
    return { ok: true };
  },

  async browserNavigate(msg) {
    const entry = page(msg.key);
    if (!entry) return { ok: false, error: 'Browser not found' };
    await navigate(entry, msg.url);
    return { ok: true, url: await currentUrl(entry) };
  },

  async browserScreenshot(msg) {
    const entry = page(msg.key);
    if (!entry) return { ok: false, error: 'Browser not found' };
    const res = await cdpSend('Page.captureScreenshot', { format: 'png' }, entry.sessionId);
    return { ok: true, data: res.data };
  },

  async browserReadPage(msg) {
    const entry = page(msg.key);
    if (!entry) return { ok: false, error: 'Browser not found' };
    const text = await evaluate(entry, `
      (function() {
        // innerText on the LIVE body, not a clone. A cloned node is detached,
        // so it has no layout, so innerText silently degrades to textContent
        // and every line break is lost ("HeadingFirst para.Second para.").
        // Live innerText also already omits script/style/noscript, because
        // they are not rendered — the clone-and-remove dance was doing damage
        // to solve a problem that did not exist.
        return (document.body.innerText || '').substring(0, 50000);
      })()
    `);
    return {
      ok: true,
      title: await evaluate(entry, 'document.title'),
      url: await currentUrl(entry),
      text,
      consoleLogs: entry.consoleLogs.slice(-20),
    };
  },

  async browserSource(msg) {
    const entry = page(msg.key);
    if (!entry) return { ok: false, error: 'Browser not found' };
    return { ok: true, html: await evaluate(entry, 'document.documentElement.outerHTML') };
  },

  async browserClick(msg) {
    const entry = page(msg.key);
    if (!entry) return { ok: false, error: 'Browser not found' };
    await evaluate(entry, `document.querySelector(${JSON.stringify(msg.selector)})?.click()`);
    return { ok: true };
  },

  async browserType(msg) {
    const entry = page(msg.key);
    if (!entry) return { ok: false, error: 'Browser not found' };
    if (msg.selector) {
      await evaluate(entry, `document.querySelector(${JSON.stringify(msg.selector)})?.focus()`);
    }
    await cdpSend('Input.insertText', { text: String(msg.text ?? '') }, entry.sessionId);
    return { ok: true };
  },

  async browserFill(msg) {
    const entry = page(msg.key);
    if (!entry) return { ok: false, error: 'Browser not found' };
    await evaluate(entry, `
      (function() {
        const el = document.querySelector(${JSON.stringify(msg.selector)});
        if (!el) throw new Error('Element not found');
        el.focus();
        el.value = ${JSON.stringify(msg.value)};
        el.dispatchEvent(new Event('input', {bubbles:true}));
        el.dispatchEvent(new Event('change', {bubbles:true}));
      })()
    `);
    return { ok: true };
  },

  async browserSelect(msg) {
    const entry = page(msg.key);
    if (!entry) return { ok: false, error: 'Browser not found' };
    await evaluate(entry, `
      (function() {
        const el = document.querySelector(${JSON.stringify(msg.selector)});
        if (!el) throw new Error('Element not found');
        el.value = ${JSON.stringify(msg.value)};
        el.dispatchEvent(new Event('change', {bubbles:true}));
      })()
    `);
    return { ok: true };
  },

  async browserEval(msg) {
    const entry = page(msg.key);
    if (!entry) return { ok: false, error: 'Browser not found' };
    const result = await evaluate(entry, msg.code, true);
    return { ok: true, result: typeof result === 'string' ? result : JSON.stringify(result) };
  },

  // The same actions as the desktop app's app/browser-pointer.js (the server
  // packages ship no app/ code but the node script), without a cursor to draw.
  async browserMouse(msg) {
    const entry = page(msg.key);
    if (!entry) return { ok: false, error: 'Browser not found' };
    try {
      const r = await headlessMouse((m, p) => cdpSend(m, p, entry.sessionId), entry.pointer || (entry.pointer = {}), msg);
      return { ok: true, ...r };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  },

  // browser_scroll as a person's wheel: the ticks browser-scroll.js planned,
  // replayed as trusted wheel input at a point (see headlessWheel).
  async browserWheel(msg) {
    const entry = page(msg.key);
    if (!entry) return { ok: false, error: 'Browser not found' };
    try {
      const r = await headlessWheel((m, p) => cdpSend(m, p, entry.sessionId), entry.pointer || (entry.pointer = {}), msg, (code) => evaluate(entry, code, true));
      return { ok: true, ...r };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  },

  // Replays a gesture planned by browser.js (planTouch): a list of CDP touch
  // events, each followed by a wait. Touch emulation goes on first so the page
  // sees a touch device rather than touch events from a mouse-only one.
  async browserTouch(msg) {
    const entry = page(msg.key);
    if (!entry) return { ok: false, error: 'Browser not found' };
    if (!entry.touch) {
      await cdpSend('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }, entry.sessionId);
      entry.touch = true;
    }
    const send = (m, p) => cdpSend(m, p, entry.sessionId);
    const listeners = msg.listenersAt ? await touchListenersAt(send, msg.listenersAt.x, msg.listenersAt.y) : undefined;
    const stepLimit = Number(msg.stepTimeout) > 0 ? Math.min(TOUCH_STEP_TIMEOUT_MAX_MS, Math.max(500, Number(msg.stepTimeout))) : 0;
    for (const st of msg.steps || []) {
      const sent = cdpSend('Input.dispatchTouchEvent', {
        type: st.type,
        touchPoints: (st.points || []).map((pt) => ({ x: pt.x, y: pt.y, id: pt.id })),
      }, entry.sessionId);
      // browser_touch's own gestures wait for the page as they always did (a
      // tap whose handler is busy for seconds is still a tap). A scroll's
      // swipe says how long a step may go unanswered (msg.stepTimeout): a
      // page that navigates under it never answers the step on its way, and
      // the scroll would hang until the command timeout (30 s).
      if (!stepLimit) { await sent; if (st.wait > 0) await new Promise((r) => setTimeout(r, st.wait)); continue; }
      sent.catch(() => { /* answered below, or too late to matter */ });
      const done = await Promise.race([sent.then(() => true), new Promise((r) => setTimeout(() => r(false), stepLimit))]);
      if (!done) {
        cdpSend('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] }, entry.sessionId).catch(() => { /* the finger is lifted when the page is back */ });
        return { ok: false, error: 'The page stopped answering touch input in the middle of the gesture (it may have navigated).' };
      }
      if (st.wait > 0) await new Promise((r) => setTimeout(r, st.wait));
    }
    return { ok: true, listeners };
  },

  async browserResize(msg) {
    const entry = page(msg.key);
    if (!entry) return { ok: false, error: 'Browser not found' };
    await cdpSend('Emulation.setDeviceMetricsOverride', {
      width: msg.width, height: msg.height, deviceScaleFactor: entry.dpr || 1, mobile: !!entry.mobile,
    }, entry.sessionId);
    return { ok: true };
  },

  async browserScroll(msg) {
    const entry = page(msg.key);
    if (!entry) return { ok: false, error: 'Browser not found' };
    await evaluate(entry, `
      (function() {
        const el = ${msg.selector ? 'document.querySelector(' + JSON.stringify(msg.selector) + ')' : 'window'};
        if (el) el.scrollBy(${msg.x || 0}, ${msg.y || 0});
      })()
    `);
    return { ok: true };
  },

  async browserWait(msg) {
    const entry = page(msg.key);
    if (!entry) return { ok: false, error: 'Browser not found' };
    const timeout = msg.timeout || 30000;
    await evaluate(entry, `
      new Promise((resolve, reject) => {
        const el = document.querySelector(${JSON.stringify(msg.selector)});
        if (el) return resolve(true);
        const obs = new MutationObserver(() => {
          if (document.querySelector(${JSON.stringify(msg.selector)})) { obs.disconnect(); resolve(true); }
        });
        obs.observe(document.body, { childList: true, subtree: true });
        setTimeout(() => { obs.disconnect(); reject(new Error('Timeout waiting for ' + ${JSON.stringify(msg.selector)})); }, ${timeout});
      })
    `, true);
    return { ok: true };
  },

  async browserGoBack(msg) {
    const entry = page(msg.key);
    if (!entry) return { ok: false, error: 'Browser not found' };
    const h = await cdpSend('Page.getNavigationHistory', {}, entry.sessionId);
    const prev = h.entries?.[h.currentIndex - 1];
    if (prev) await cdpSend('Page.navigateToHistoryEntry', { entryId: prev.id }, entry.sessionId);
    return { ok: true };
  },

  async browserGoForward(msg) {
    const entry = page(msg.key);
    if (!entry) return { ok: false, error: 'Browser not found' };
    const h = await cdpSend('Page.getNavigationHistory', {}, entry.sessionId);
    const next = h.entries?.[h.currentIndex + 1];
    if (next) await cdpSend('Page.navigateToHistoryEntry', { entryId: next.id }, entry.sessionId);
    return { ok: true };
  },

  async browserConsole(msg) {
    const entry = page(msg.key);
    if (!entry) return { ok: false, error: 'Browser not found' };
    let logs = entry.consoleLogs;
    if (msg.countOnly) return { ok: true, count: logs.length };
    const start = msg.start || 0;
    const end = msg.end || logs.length;
    logs = logs.slice(start, end);
    if (msg.clear) entry.consoleLogs = [];
    return { ok: true, logs };
  },

  async browserNetwork(msg) {
    const entry = page(msg.key);
    if (!entry) return { ok: false, error: 'Browser not found' };
    if (msg.action === 'start') { entry.recording = true; entry.networkEntries = []; return { ok: true, recording: true }; }
    if (msg.action === 'stop') { entry.recording = false; return { ok: true, recording: false }; }
    if (msg.action === 'clear') { entry.networkEntries = []; return { ok: true, recording: entry.recording }; }
    if (msg.action === 'log') {
      const total = entry.networkEntries.length;
      if (msg.countOnly) return { ok: true, recording: entry.recording, total };
      const requests = entry.networkEntries.slice(msg.start || 0, msg.end || undefined);
      return { ok: true, requests, recording: entry.recording, total };
    }
    return { ok: false, error: 'Unknown network action' };
  },

  async browserCookies(msg) {
    const entry = page(msg.key);
    if (!entry) return { ok: false, error: 'Browser not found' };
    if (!msg.action || msg.action === 'get') {
      const res = await cdpSend('Network.getCookies', {}, entry.sessionId);
      let cookies = res.cookies || [];
      const f = msg.filter || {};
      // Electron filters server-side; CDP does not, so the same filter keys are
      // applied here rather than handing back everything and calling it a match.
      if (f.name) cookies = cookies.filter((c) => c.name === f.name);
      if (f.domain) cookies = cookies.filter((c) => (c.domain || '').includes(f.domain));
      if (f.path) cookies = cookies.filter((c) => c.path === f.path);
      if (f.secure !== undefined) cookies = cookies.filter((c) => !!c.secure === !!f.secure);
      if (f.session !== undefined) cookies = cookies.filter((c) => (c.expires === -1) === !!f.session);
      return { ok: true, cookies };
    }
    if (msg.action === 'set' && msg.cookie) {
      const c = msg.cookie;
      const params = { name: c.name, value: c.value ?? '' };
      if (c.url) params.url = c.url; else params.url = await currentUrl(entry);
      if (c.domain) params.domain = c.domain;
      if (c.path) params.path = c.path;
      if (c.secure !== undefined) params.secure = !!c.secure;
      if (c.httpOnly !== undefined) params.httpOnly = !!c.httpOnly;
      if (c.expirationDate) params.expires = c.expirationDate;
      const res = await cdpSend('Network.setCookie', params, entry.sessionId);
      if (res.success === false) return { ok: false, error: 'The browser rejected that cookie' };
      return { ok: true };
    }
    if (msg.action === 'delete') {
      const url = msg.url || await currentUrl(entry);
      await cdpSend('Network.deleteCookies', { name: msg.cookie?.name || '', url }, entry.sessionId);
      return { ok: true };
    }
    return { ok: false, error: 'Unknown cookie action' };
  },

  async browserSnapshot(msg) {
    const entry = page(msg.key);
    if (!entry) return { ok: false, error: 'Browser not found' };
    const tree = await evaluate(entry, `
      (function walk(el, depth) {
        if (depth > ${msg.maxDepth || 10}) return null;
        const role = el.getAttribute?.('role') || el.tagName?.toLowerCase() || '';
        const label = el.getAttribute?.('aria-label') || el.textContent?.substring(0, 80) || '';
        const children = [];
        for (const c of (el.children || [])) { const r = walk(c, depth+1); if(r) children.push(r); }
        return { role, label: label.trim(), children: children.length ? children : undefined };
      })(document.body, 0)
    `);
    const text = JSON.stringify(tree, null, 2);
    return { ok: true, snapshot: text.substring(0, msg.maxLength || 50000) };
  },

  async browserElements(msg) {
    const entry = page(msg.key);
    if (!entry) return { ok: false, error: 'Browser not found' };
    const sel = msg.selector || 'a,button,input,select,textarea,[role="button"],[onclick]';
    const elements = await evaluate(entry, `
      Array.from(document.querySelectorAll(${JSON.stringify(sel)})).map(el => ({
        tag: el.tagName.toLowerCase(),
        id: el.id || undefined,
        class: el.className || undefined,
        text: (el.textContent || '').trim().substring(0, 80),
        type: el.type || undefined,
        href: el.href || undefined,
        value: el.value || undefined,
      }))
    `);
    if (msg.countOnly) return { ok: true, count: elements.length };
    return { ok: true, elements: elements.slice(msg.start || 0, msg.end || elements.length) };
  },

  async browserPdf(msg) {
    const entry = page(msg.key);
    if (!entry) return { ok: false, error: 'Browser not found' };
    const res = await cdpSend('Page.printToPDF', {
      landscape: msg.landscape || false, printBackground: true,
    }, entry.sessionId);
    return { ok: true, data: res.data };
  },
};

export function supports(type) { return Object.prototype.hasOwnProperty.call(ops, type); }

/**
 * Run one browser operation. Mirrors the reply shape the desktop host sends
 * back over IPC, so browser.js cannot tell which backend answered.
 */
export async function handle(msg) {
  const op = ops[msg?.type];
  if (!op) return { ok: false, error: 'Unsupported browser operation: ' + (msg?.type || '?') };
  clearTimeout(idleTimer);
  idleTimer = null;
  try {
    await ensureBrowser();
    return await op(msg);
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
  } finally {
    armIdleShutdown();
  }
}

// The most a caller may ask one touch step to wait (msg.stepTimeout, see browserTouch).
const TOUCH_STEP_TIMEOUT_MAX_MS = 10000;

// ─── browser_mouse (see browserMouse) ───
const MOUSE_BUTTONS = { left: 1, right: 2, middle: 4 };
const finiteOrNull = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
export async function headlessMouse(send, state, msg) {
  const action = msg.action || 'click';
  const button = msg.button || 'left';
  if (!['move', 'click', 'double_click', 'down', 'up', 'drag'].includes(action)) throw new Error('unknown mouse action ' + action);
  if (!MOUSE_BUTTONS[button]) throw new Error('button must be "left", "right" or "middle"');
  const x = finiteOrNull(msg.x), y = finiteOrNull(msg.y);
  if (action !== 'up' && (x == null || y == null)) throw new Error(`${action} needs x and y`);
  if (action === 'drag' && (finiteOrNull(msg.toX) == null || finiteOrNull(msg.toY) == null)) throw new Error('drag needs toX and toY (where to release)');
  const ev = (type, px, py, extra) => send('Input.dispatchMouseEvent', { type, x: px, y: py, ...extra });
  const held = () => (state.down ? { button: state.down, buttons: MOUSE_BUTTONS[state.down] } : { button: 'none', buttons: 0 });
  async function travel(tx, ty, ms) {
    if (state.down && state.x != null) {
      const n = Math.max(2, Math.min(120, Math.round((ms || 0) / 16)));
      const fx = state.x, fy = state.y;
      for (let i = 1; i <= n; i++) {
        await ev('mouseMoved', fx + ((tx - fx) * i) / n, fy + ((ty - fy) * i) / n, held());
        if (ms > 0) await new Promise((r) => setTimeout(r, ms / n));
      }
    } else {
      await ev('mouseMoved', tx, ty, held());
    }
    state.x = tx; state.y = ty;
  }
  const press = async (n = 1) => { state.down = button; await ev('mousePressed', state.x, state.y, { button, buttons: MOUSE_BUTTONS[button], clickCount: n }); };
  const release = async (n = 1) => { const b = state.down || button; state.down = null; await ev('mouseReleased', state.x, state.y, { button: b, buttons: 0, clickCount: n }); };
  const dur = Math.min(10000, Math.max(0, finiteOrNull(msg.duration) ?? 0));
  if (action === 'move') await travel(x, y, dur);
  else if (action === 'click' || action === 'double_click') {
    if (state.down) await release();
    await travel(x, y, 0); await press(1); await release(1);
    if (action === 'double_click') { await press(2); await release(2); }
  } else if (action === 'down') { if (state.down) await release(); await travel(x, y, 0); await press(1); }
  else if (action === 'up') {
    if (x != null && y != null) await travel(x, y, dur);
    if (state.x == null) throw new Error('up needs x and y: the pointer has not been anywhere yet');
    if (state.down) await release();
  } else if (action === 'drag') {
    if (state.down) await release();
    await travel(x, y, 0); await press(1);
    await travel(finiteOrNull(msg.toX), finiteOrNull(msg.toY), finiteOrNull(msg.duration) ?? 500);
    await release(1);
  }
  return { x: state.x, y: state.y, held: state.down || null };
}

// ─── browser_scroll's wheel (see browserWheel) ───
// The same as the desktop app's runWheel (app/browser-pointer.js): the mouse
// goes to the point, then each tick is one CDP mouseWheel event there, which
// the browser hit-tests and delivers as a real wheel (isTrusted, the scroller
// under the pointer takes it, the page's wheel and scroll listeners run).
// msg: { x, y, ticks: [{ dx, dy, wait }], aim?, vet? }. The ticks are planned by
// the server (browser-scroll.js), so their size and pace can change with no
// host update. aim, when given, is the source of a page function (x, y) →
// JSON point or null: asked before every tick, because what is under the
// pointer changes as the page moves (a list that slides under it would take
// the next tick). null stops the wheel there; the server sees how far it got.
// { gone: true } stops it too: the page navigated, nothing more is sent.
const WHEEL_MAX_TICKS = 60;
const WHEEL_MAX_WAIT_MS = 500;
// (The same in app/browser-pointer.js.) The aim's answer may carry `vet: [[x, y], ...]`
// beside its point: "look at what is at these points, then ask again". Only
// the debugger can list listeners, so the host does: it takes the elements
// at those points from the page (msg.vet.stack), asks for each one's
// listeners, tells the page where the wheel listeners that could cancel are
// (msg.vet.mark), and asks the aim again with `true`. What it finds is a
// hint for where to aim, no more. When the look cannot be done (no scripts
// in the message, the debugger refuses) the tick goes to the point the
// answer already gave: a host that cannot look loses nothing.
const WHEEL_VET_ROUNDS = 8;
const WHEEL_VET_POINTS = 300;
export async function vetWheelPoints(send, points, vet) {
  const GROUP = 'crundi-wheel';
  const pts = [];
  for (const pt of (Array.isArray(points) ? points : []).slice(0, WHEEL_VET_POINTS)) {
    const px = Math.round(Number(pt && pt[0])), py = Math.round(Number(pt && pt[1]));
    if (Number.isFinite(px) && Number.isFinite(py)) pts.push([px, py]);
  }
  if (!pts.length) return;
  try {
    const arr = await send('Runtime.evaluate', { objectGroup: GROUP, returnByValue: false, expression: `${vet.stack}(${JSON.stringify(pts)})` });
    const id = arr && arr.result && arr.result.objectId;
    if (!id) throw new Error('the page did not hand over what is at those points');
    const props = await send('Runtime.getProperties', { objectId: id, ownProperties: true });
    const items = ((props && props.result) || []).filter((p) => /^\d+$/.test(p.name) && p.value && p.value.objectId).sort((a, b) => a.name - b.name);
    // One text per element: '' for no wheel listener that could cancel, else
    // where those listeners are in the page's scripts (the same listener on
    // another element gives the same text).
    const sigs = await Promise.all(items.map(async (it) => {
      try {
        const res = await send('DOMDebugger.getEventListeners', { objectId: it.value.objectId });
        const ls = ((res && res.listeners) || []).filter((l) => /^(wheel|mousewheel|DOMMouseScroll)$/.test(l.type) && !l.passive);
        return ls.map((l) => `${l.scriptId || ''}:${l.lineNumber ?? ''}:${l.columnNumber ?? ''}`).sort().join('|');
      } catch { return ''; }
    }));
    await send('Runtime.callFunctionOn', { objectId: id, functionDeclaration: vet.mark, arguments: [{ value: sigs }], returnByValue: true });
  } finally {
    Promise.resolve().then(() => send('Runtime.releaseObjectGroup', { objectGroup: GROUP })).catch(() => { /* nothing to release */ });
  }
}

export async function headlessWheel(send, state, msg, evalPage = null) {
  let x = finiteOrNull(msg.x), y = finiteOrNull(msg.y);
  if (x == null || y == null) throw new Error('wheel needs x and y (where the pointer is)');
  const ticks = Array.isArray(msg.ticks) ? msg.ticks.slice(0, WHEEL_MAX_TICKS) : [];
  const aim = typeof msg.aim === 'string' && msg.aim && evalPage ? msg.aim : '';
  const canVet = !!(msg.vet && typeof msg.vet.stack === 'string' && typeof msg.vet.mark === 'string');
  const held = state.down ? { button: state.down, buttons: MOUSE_BUTTONS[state.down] } : { button: 'none', buttons: 0 };
  const moveTo = async (px, py) => { await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: px, y: py, ...held }); state.x = px; state.y = py; };
  let sent = 0, stopped = false, moved = false, gone = false, at = null;
  let lastAt = 0, gap = 0, aimCost = 0;
  for (const t of ticks) {
    const dx = finiteOrNull(t && t.dx) ?? 0, dy = finiteOrNull(t && t.dy) ?? 0;
    if (dx || dy) {
      // Ticks are `wait` apart, and what aiming and looking take counts
      // towards that. The waiting is done BEFORE the aim, though, by about
      // what an aim takes: a point aimed at and then sent to 30 ms later may
      // by then be on another page.
      const early = lastAt + gap - Date.now() - aimCost;
      if (early > 0) await new Promise((r) => setTimeout(r, early));
      const aimedAt = Date.now();
      if (aim) {
        let p = null;
        for (let round = 0; round <= WHEEL_VET_ROUNDS; round++) {
          try { const v = await evalPage(`(${aim})(${x},${y}${round ? ',true' : ''})`); p = typeof v === 'string' ? JSON.parse(v) : v; } catch { p = null; }
          if (!p || !Array.isArray(p.vet) || !canVet || round === WHEEL_VET_ROUNDS) break;
          // A look that fails: the tick goes to the point this answer gave.
          try { await vetWheelPoints(send, p.vet, msg.vet); } catch { break; }
        }
        if (p && p.gone) { gone = true; break; }
        if (!p || finiteOrNull(p.x) == null || finiteOrNull(p.y) == null) { stopped = true; break; }
        if (p.at && typeof p.at === 'object') at = p.at;
        if (p.x !== x || p.y !== y) { x = Number(p.x); y = Number(p.y); moved = false; }
      }
      if (!moved) { await moveTo(x, y); moved = true; }
      aimCost = Math.min(200, Math.round((aimCost + (Date.now() - aimedAt)) / 2));
      const due = lastAt + gap - Date.now();
      if (due > 0) await new Promise((r) => setTimeout(r, due));
      await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: dx, deltaY: dy, ...held });
      lastAt = Date.now();
      sent++;
    }
    gap = Math.min(WHEEL_MAX_WAIT_MS, Math.max(0, finiteOrNull(t && t.wait) ?? 0));
  }
  const rest = lastAt + gap - Date.now();
  if (sent && rest > 0) await new Promise((r) => setTimeout(r, rest));
  // at: where the page said the scroller was at the last aim; gone: the
  // page's scroll state was not there any more (it navigated).
  return { x, y, ticks: sent, ...(stopped ? { stopped: true } : {}), ...(gone ? { stopped: true, gone: true } : {}), ...(at ? { at } : {}) };
}
