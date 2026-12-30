/**
 * server-update.js — is there a newer Crundi, and can this machine take it?
 *
 * The desktop app updates itself through electron-updater. A server has none
 * of that: it is a tarball someone unpacked, usually on a box they only visit
 * when something is wrong. So it asks GitHub what the latest release is, says
 * so in Settings, and can pull it down on request.
 *
 * Deliberately NOT automatic. Updating restarts the server, which kills every
 * running Claude session and terminal on it. That is a decision for whoever is
 * using it, not for a timer — so this reports, and applies only when asked.
 */

import { userInfo } from 'node:os';
import { readFileSync, existsSync, writeFileSync, mkdirSync, statSync, unlinkSync, readdirSync, rmSync } from 'fs';
import { join, dirname } from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { tmpdir } from 'os';
import { config } from './config.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

/** The install prefix: the directory holding src/, app/ and node_modules/. */
const ROOT = join(__dirname, '..');

const REPO = process.env.CRUNDI_REPO || 'TheRealFaruhaan/crundi';
const API = `https://api.github.com/repos/${REPO}/releases/latest`;
// Dev channel: the recent releases of either kind, to pick the highest version.
const API_LIST = `https://api.github.com/repos/${REPO}/releases?per_page=30`;

// GitHub allows 60 unauthenticated calls an hour per IP. Six hours is far
// inside that even with several servers behind one address, and a release is
// not something you need to hear about within the minute.
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const MIN_RECHECK_MS = 5 * 1000;           // anti-burst floor for a forced check
// How soon to look again when a release is found mid-publish.
const RETRY_WHILE_PUBLISHING_MS = 3 * 60 * 1000;

let state = {
  checkedAt: 0,
  latest: null,          // { version, tag, url, asset, prerelease }
  error: '',
  applying: false,
  log: '',
  // The last update that did not finish: { version, reason, at }, where reason
  // is the whole sentence to show. Kept until the next one starts (or the
  // server restarts), so Settings can say why.
  failure: null,
};
let timer = null;

/** This build's version, read from the package.json beside the code. */
export function currentVersion() {
  try {
    return JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf-8')).version || '0.0.0';
  } catch {
    return '0.0.0';
  }
}

/**
 * Compare two semver-ish strings. Only the numeric core matters here; a
 * prerelease suffix (1.4.0-dev.3) sorts BELOW the same release (1.4.0), which
 * is what you want when running a dev build against a published one.
 */
export function isNewer(a, b) {
  const parse = (v) => {
    const m = String(v).match(/^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/);
    if (!m) return null;
    return { nums: [+m[1], +m[2], +m[3]], pre: m[4] ? m[4].split('.') : [] };
  };
  const x = parse(a), y = parse(b);
  if (!x || !y) return false;
  for (let i = 0; i < 3; i++) {
    if (x.nums[i] !== y.nums[i]) return x.nums[i] > y.nums[i];
  }
  // Same numbers: a release beats a prerelease, and neither beats itself.
  if (!x.pre.length && y.pre.length) return true;
  if (x.pre.length && !y.pre.length) return false;
  if (!x.pre.length) return false;
  // Both prereleases: compare part by part, numbers as numbers, so dev.10 is
  // newer than dev.9 (and dev.2 newer than dev.1, which used to tie).
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i], q = y.pre[i];
    if (p === undefined) return false;
    if (q === undefined) return true;
    const pn = /^\d+$/.test(p), qn = /^\d+$/.test(q);
    if (pn && qn && +p !== +q) return +p > +q;
    if (pn !== qn) return !pn;
    if (p !== q) return p > q;
  }
  return false;
}

// ─── Channel ───
// production: GitHub's latest release, which never includes a prerelease.
// dev: the highest version of either kind, so a newer production release is
// still offered over a dev build. Neither ever offers an older version, so
// leaving dev waits for a production release newer than the build installed.
const CHANNEL_FILE = () => join(config.dataDir, 'update-channel.json');
export function getChannel() {
  try { return JSON.parse(readFileSync(CHANNEL_FILE(), 'utf-8')).channel === 'dev' ? 'dev' : 'production'; }
  catch { return 'production'; }
}
export function setChannel(ch) {
  const next = ch === 'dev' ? 'dev' : 'production';
  mkdirSync(config.dataDir, { recursive: true });
  writeFileSync(CHANNEL_FILE(), JSON.stringify({ channel: next }), { mode: 0o600 });
  state.latest = null; state.checkedAt = 0; state.error = '';
  return next;
}

/** The release asset this platform could actually install. */
function assetFor(assets) {
  if (process.platform !== 'linux') return null;
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
  const re = new RegExp('^crundi-server-linux-' + arch + '-.*[.]tar[.]gz$');
  return (assets || []).find(a => re.test(a.name)) || null;
}

/**
 * Why this install cannot update itself, or '' when it can.
 *
 * Being honest here matters more than being permissive: an update that half
 * applies on an unsupported layout leaves a server that will not boot, on a
 * machine nobody is sitting at.
 */
export function updateBlocker(latest) {
  // It would write over the checkout it runs from, and end by restarting the service: the live server.
  if (process.env.CRUNDI_DEV === '1') return 'A dev Crundi does not update itself. Update its checkout.';
  if (process.versions.electron) return 'The desktop app updates itself — this is only for servers.';
  if (process.platform !== 'linux') {
    return 'Self-update is only wired up for the Linux tarball. Re-run the installer to upgrade.';
  }
  if (!existsSync(join(ROOT, 'scripts', 'install.sh'))) {
    return 'This install has no scripts/install.sh, so it was not installed from a release tarball.';
  }
  try {
    // Refuse rather than fail halfway through: an update that cannot write is
    // better caught before it has replaced anything.
    const probe = join(ROOT, '.write-probe');
    writeFileSync(probe, 'x');
    try { unlinkSync(probe); } catch { /* leaving it is harmless */ }
  } catch {
    // Usually an install (or a repair) run as root left the files root's.
    const who = (() => { try { return userInfo().username; } catch { return ''; } })();
    return `${ROOT} is not writable by this process${who ? ` (running as ${who})` : ''}. `
      + `An install run as root probably left it owned by root. Fix it with: sudo chown -R ${who || '$USER'}: ${ROOT}`;
  }
  if (latest && !latest.asset) {
    // Almost always a race rather than a broken release: the main workflow
    // creates the release with the Windows installer, and the one that attaches
    // the Linux tarball finishes minutes later. A check landing in that gap used
    // to cache the gap and report it as permanent.
    return `The Linux server package for ${latest.version} has not been attached yet — `
      + 'the release is still publishing. It will clear on the next check.';
  }
  return '';
}

/** Ask GitHub. Cached; `force` bypasses the interval but not the floor. */
export async function check({ force = false } = {}) {
  const age = Date.now() - state.checkedAt;
  if (!force && age < CHECK_INTERVAL_MS && state.latest) return state.latest;
  // A forced check still gets an anti-burst floor, but a few seconds - not a
  // minute. Someone pressing "check" wants an answer, and someone about to
  // install wants the real latest.
  if (force && age < MIN_RECHECK_MS && state.latest) return state.latest;

  try {
    const dev = getChannel() === 'dev';
    const res = await fetch(dev ? API_LIST : API, {
      headers: { 'Accept': 'application/vnd.github+json', 'User-Agent': 'crundi' },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`GitHub returned ${res.status}`);
    let body = await res.json();
    if (dev) {
      // Highest version of either kind. A release whose Linux package is not
      // attached yet still wins: the blocker says it is publishing.
      let best = null;
      for (const r of Array.isArray(body) ? body : []) {
        if (r.draft) continue;
        const v = String(r.tag_name || '').replace(/^v/, '');
        if (!best || isNewer(v, String(best.tag_name || '').replace(/^v/, ''))) best = r;
      }
      if (!best) throw new Error('No releases found');
      body = best;
    }
    const version = String(body.tag_name || '').replace(/^v/, '');
    state.latest = {
      version,
      tag: body.tag_name,
      url: body.html_url,
      notes: String(body.body || '').slice(0, 4000),
      asset: assetFor(body.assets),
      prerelease: !!body.prerelease,
    };
    state.error = '';
  } catch (err) {
    state.error = err.message;
  }
  state.checkedAt = Date.now();
  // A release whose platform asset is not attached yet is a passing state, so
  // do not sit on it for the full six hours. Age the timestamp so the next
  // poll retries within minutes and the answer corrects itself.
  if (state.latest && !state.latest.asset && isNewer(state.latest.version, currentVersion())) {
    state.checkedAt = Date.now() - (CHECK_INTERVAL_MS - RETRY_WHILE_PUBLISHING_MS);
  }
  return state.latest;
}

/** Everything Settings needs to draw the section. */
export function status() {
  const current = currentVersion();
  const latest = state.latest;
  const available = !!(latest && isNewer(latest.version, current));
  return {
    current,
    latest: latest ? latest.version : '',
    notesUrl: latest ? latest.url : '',
    available,
    checkedAt: state.checkedAt,
    error: state.error,
    applying: state.applying,
    // Optional (capability 'update-failure'): why the last update did not
    // finish. Clients show failure.reason as it is.
    failure: state.failure,
    log: state.log.slice(-4000),
    blocker: available ? updateBlocker(latest) : '',
    channel: getChannel(),
    latestKind: latest ? (latest.prerelease ? 'dev' : 'production') : '',
    currentIsDev: /-/.test(current),
  };
}

// The unit is called crundi either way; which manager owns it depends on how
// it was installed, so try the system one and fall back to the user one.
const RESTART_CMD = 'systemctl restart crundi 2>/dev/null || systemctl --user restart crundi 2>/dev/null || echo "could not restart automatically - restart Crundi yourself"';

/**
 * The shell script that does an update: download, unpack, install, restart.
 *
 * install.sh loads the new native modules from the unpacked copy before it
 * touches the install (and rebuilds one that does not load), so a release that
 * cannot run on this system stops here with the old version still in place.
 * Whatever stops the script, its EXIT trap writes a "=== failed while ..."
 * line: failureFromLog() below turns that into the reason Settings shows.
 */
export function updateScript({ version, assetName, url, work, logFile, root, restartCmd = RESTART_CMD }) {
  return `#!/bin/sh
# Written by Crundi to update itself. Safe to delete.
set -e
exec >>"${logFile}" 2>&1
echo "=== $(date -Iseconds) updating to ${version} ==="
STAGE="starting"
# On any failure: say where it stopped, and remove the download and its
# unpacked copy (about 1 GB) instead of leaving them for the next start.
trap 'code=$?; if [ "$code" -ne 0 ]; then echo "=== failed while $STAGE (exit $code) ==="; cd /; rm -rf "${work}"; fi' EXIT
rm -rf "${work}"
mkdir -p "${work}"
cd "${work}"
STAGE="downloading ${assetName}"
echo "downloading ${assetName}"
curl -fsSL -o pkg.tar.gz "${url}"
STAGE="unpacking ${assetName}"
tar xzf pkg.tar.gz
cd crundi
STAGE="installing"
echo "installing into ${root}"
# bash, NOT sh: install.sh uses 'set -o pipefail', which dash rejects
# outright - and /bin/sh is dash on Debian and Ubuntu.
bash scripts/install.sh --no-service --prefix "${root}"
# The download and its unpacked copy (about 1 GB) are no longer needed.
cd /
rm -rf "${work}"
STAGE="restarting"
echo "restarting"
${restartCmd}
echo "=== done ==="
`;
}

/**
 * Why the last update in a log stopped, or '' when it did not (it finished, or
 * is still running). Reads the part after the last "updating to" header: the
 * stage from the script's "failed while" line, the reason from install.sh's
 * own error (its "✗" lines) or, without one, the last thing printed.
 */
export function failureFromLog(text) {
  const clean = String(text || '').replace(/\x1b\[[0-9;]*m/g, '').replace(/\r/g, '');
  const lines = clean.split('\n');
  let from = 0;
  for (let i = 0; i < lines.length; i++) if (/^=== \S+ updating to .* ===$/.test(lines[i])) from = i + 1;
  const run = lines.slice(from);
  const end = run.findIndex(l => /^=== failed while .* \(exit \d+\) ===$/.test(l));
  if (end < 0) return '';
  const stage = run[end].match(/^=== failed while (.*) \(exit \d+\) ===$/)[1];
  const before = run.slice(0, end);
  let at = -1;
  for (let i = 0; i < before.length; i++) if (/^\s*✗ /.test(before[i])) at = i;
  const said = at >= 0
    ? before.slice(at).join(' ').replace(/^\s*✗ /, '')
    : (before.filter(l => l.trim()).pop() || '');
  const reason = said.replace(/\s+/g, ' ').trim().slice(0, 900);
  return `The update stopped while ${stage}` + (reason ? `: ${reason}` : '.');
}

/**
 * The update script has ended and this server is still here to see it: either
 * it failed, or it installed and could not restart the service. Both leave the
 * old code running, and both must end "applying" so that another try is not
 * refused with "An update is already running".
 *
 * `reason` is the whole sentence a client shows, as it is: the two cases need
 * opposite openings ("was not installed" / "is installed, but"), and a client
 * that added its own would be wrong for one of them.
 */
function updateEnded(version, code, signal) {
  state.applying = false;
  const reason = code === 0
    ? `Version ${version} is installed, but Crundi could not restart itself. Restart it to finish the update.`
    : notInstalled(version, failureFromLog(readLog())
        || `The update stopped${signal ? ` (${signal})` : code == null ? '' : ` (exit ${code})`} before it finished. See update.log in the data folder.`);
  state.failure = { version, reason, at: Date.now() };
  state.log = reason;
  console.warn(`[update] ${reason}`);
}

/** What a client shows for an update that did not go in. */
function notInstalled(version, why) {
  return `The update to ${version} was not installed. ${why}`;
}

/**
 * Download the release and hand it to the installer, detached.
 *
 * Detached on purpose: the last thing the script does is restart the service,
 * which kills this process. A child in our own process group would die with it
 * halfway through, leaving a half-written install.
 */
export async function apply() {
  // ALWAYS re-check before downloading. state.latest can be hours old - the
  // interval is six hours - and installing whatever was newest last time we
  // looked means "update" can fetch a version that is no longer the latest, or
  // one already installed. Ask GitHub now, then install what it says.
  await check({ force: true }).catch(() => { /* fall back to what we have */ });

  const latest = state.latest;
  if (!latest) return { ok: false, error: 'No release information yet — check for updates first.' };
  if (!isNewer(latest.version, currentVersion())) return { ok: false, error: 'Already up to date.' };
  const blocker = updateBlocker(latest);
  if (blocker) return { ok: false, error: blocker };
  if (state.applying) return { ok: false, error: 'An update is already running.' };
  return startUpdate(latest);
}

/**
 * Write the update script and start it. apply() is the way in; this is apart
 * so a test can run a whole update against folders of its own (`root`, and a
 * `restartCmd` that restarts nothing).
 */
export function startUpdate(latest, { root = ROOT, restartCmd = RESTART_CMD, onEnd = null } = {}) {
  const work = join(tmpdir(), `crundi-update-${latest.version}`);
  const logFile = join(config.dataDir, 'update.log');
  const script = updateScript({
    version: latest.version, assetName: latest.asset.name, url: latest.asset.browser_download_url,
    work, logFile, root, restartCmd,
  });

  try {
    mkdirSync(config.dataDir, { recursive: true });
    const path = join(config.dataDir, 'update.sh');
    writeFileSync(path, script, { mode: 0o700 });
    const child = spawn('/bin/sh', [path], { detached: true, stdio: 'ignore' });
    // A successful update never gets here: the restart takes this process
    // down first. So an exit this server sees is an update that did not land.
    child.on('exit', (code, signal) => { updateEnded(latest.version, code, signal); if (onEnd) onEnd(code, signal); });
    child.on('error', (err) => {
      state.applying = false;
      state.failure = { version: latest.version, reason: notInstalled(latest.version, `Could not start the update: ${err.message}`), at: Date.now() };
      if (onEnd) onEnd(null, null);
    });
    child.unref();
    state.applying = true;
    state.failure = null;
    state.log = `Update to ${latest.version} started. The server will restart when it finishes.`;
    console.log(`[update] Applying ${latest.version} — log: ${logFile}`);
    return { ok: true, version: latest.version, logFile };
  } catch (err) {
    return { ok: false, error: `Could not start the update: ${err.message}` };
  }
}

/** Read back what the detached updater has written, for the UI. */
export function readLog() {
  try {
    const f = join(config.dataDir, 'update.log');
    if (!existsSync(f)) return '';
    const size = statSync(f).size;
    const buf = readFileSync(f, 'utf-8');
    return size > 8000 ? buf.slice(-8000) : buf;
  } catch {
    return '';
  }
}

// An update folder untouched for this long is a leftover. A real update is done
// in minutes; what this sweep is for has been lying there for days.
const LEFTOVER_AGE_MS = 60 * 60 * 1000;

/**
 * Updates left behind by earlier versions of the script, which never removed
 * their download (about 1 GB each, one per update, in the temp folder).
 *
 * The temp folder is shared, so a folder here may be an update that ANOTHER
 * Crundi on this machine is running right now (state.applying only knows about
 * this process). Two rules keep the sweep off those:
 *   - a folder changed within the last hour is left alone;
 *   - a dev instance sweeps nothing: it runs beside the live server, whose
 *     folders these are, and never updates itself.
 */
export function cleanLeftovers() {
  if (state.applying) return 0;
  if (process.env.CRUNDI_DEV === '1') return 0;
  let n = 0;
  try {
    for (const name of readdirSync(tmpdir())) {
      if (!/^crundi-update-[0-9][0-9A-Za-z.+-]*$/.test(name)) continue;
      const dir = join(tmpdir(), name);
      try {
        if (Date.now() - statSync(dir).mtimeMs < LEFTOVER_AGE_MS) continue;
        rmSync(dir, { recursive: true, force: true });
        n++;
      } catch { /* another user's, or busy */ }
    }
  } catch { /* no temp folder to read */ }
  if (n) console.log(`[update] removed ${n} leftover update folder(s) from ${tmpdir()}`);
  return n;
}

/** Check now, then on an interval. Failures are logged once and retried later. */
export function start() {
  cleanLeftovers();
  if (timer) return;
  check().catch(() => { /* recorded in state.error */ });
  timer = setInterval(() => check().catch(() => {}), CHECK_INTERVAL_MS);
  if (timer.unref) timer.unref();
}

export function stop() {
  if (timer) { clearInterval(timer); timer = null; }
}
