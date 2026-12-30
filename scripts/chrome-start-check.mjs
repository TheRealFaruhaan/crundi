#!/usr/bin/env node
/**
 * chrome-start-check.mjs — does a real Chrome start here? The first step of the release's Chrome job
 * (.github/workflows/release.yml, `chrome`), and the probe for the Windows VM (docs/build/next-3.md, H).
 *
 * One Chrome is started the way the server starts it, through src/browser-headless.js (its limit,
 * its pipe, its sandbox rule), and a page is opened in it. When that works it says so and exits 0.
 * When it does not, the same Chrome is started again in each of a few variants, one by one, each with
 * Chrome's own logging on, so the report says what differs: its pipe against a port, with
 * --do-not-de-elevate, in the temp folder's long name when it has an 8.3 one (RUNNER~1), and without
 * the sandbox. Each says whether Chrome answered, exited (its code) or was still silent at its limit,
 * the end of its stderr, and how many of its processes were left. Nothing is ever left running.
 *
 * On GitHub (GITHUB_ACTIONS): a Chrome that does not start, or none found, is a ::warning:: with all of that, and
 * CRUNDI_NO_CHROME=1 goes into GITHUB_ENV, so the suites after it SKIP as they did before this job
 * existed and a release is not held up by it. Exit 0 either way: only a fault of this script is 1.
 *
 *   node scripts/chrome-start-check.mjs [--limit-s 240] [--report file] [--all] [--chrome path]
 *     --limit-s  the most it may take in all (default 240: four minutes)
 *     --report   also write the whole report to this file (the job keeps it as an artifact)
 *     --all      try every variant even when the first start worked (the VM probe)
 *     --chrome   this Chrome (else CRUNDI_CHROME, else the one the server would find)
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync, appendFileSync, realpathSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import os from 'node:os';

const arg = (name, dflt) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : dflt; };
const LIMIT_MS = Math.max(30, Number(arg('--limit-s', 240)) || 240) * 1000;
const REPORT = arg('--report', '');
const ALL = process.argv.includes('--all');
const T0 = Date.now();
const left = () => LIMIT_MS - (Date.now() - T0);
const win = process.platform === 'win32';
const lines = [];
const say = (s = '') => { console.log(s); lines.push(s); };
const secs = (ms) => (ms / 1000).toFixed(1) + ' s';

// The page snippets and the server's start are its own: a dev instance with no .env, data in a folder of its
// own. Never the DATA_DIR or DOTENV_PATH it was started with: a Chrome kept there, or a .env's, is not this check's.
const data = mkdtempSync(join(os.tmpdir(), 'chrome-start-check-'));
process.env.CRUNDI_DEV = '1';
process.env.DATA_DIR = join(data, 'data');
process.env.DOTENV_PATH = join(data, 'no.env');
delete process.env.CRUNDI_NO_CHROME;
// --chrome names the one to try: one that is not there is no Chrome found (not the next one the server would find).
const NAMED = arg('--chrome', '');
if (NAMED) process.env.CRUNDI_CHROME = NAMED;
// Each PowerShell or whoami call is counted in the limit too: given what is left, never more than 30 s.
const callMs = () => Math.max(1000, Math.min(30000, left() - 5000));

/** What this process runs as, on Windows: its integrity level, its session, its user. */
function whoAmI() {
  if (!win) return `uid ${process.getuid?.()}`;
  const r = spawnSync('whoami', ['/groups', '/fo', 'csv', '/nh'], { encoding: 'utf8', windowsHide: true, timeout: callMs() });
  const g = String(r.stdout || '');
  const level = /S-1-16-16384/.test(g) ? 'System' : /S-1-16-12288/.test(g) ? 'High (elevated)' : /S-1-16-8192/.test(g) ? 'Medium (not elevated)' : /S-1-16-4096/.test(g) ? 'Low' : 'unknown';
  const s = spawnSync('powershell', ['-NoProfile', '-Command', '(Get-Process -Id $PID).SessionId; [Environment]::UserName'], { encoding: 'utf8', windowsHide: true, timeout: callMs() });
  const [session, user] = String(s.stdout || '').trim().split(/\r?\n/);
  return `user ${user || '?'}, integrity ${level}, session ${session ?? '?'}${session === '0' ? ' (services, no desktop)' : ''}`;
}

/** Chrome's version, from its folder (Windows: Application\<version>\) or --version. */
function versionOf(bin) {
  try {
    const v = readdirSync(dirname(bin)).find((n) => /^\d+\.\d+\.\d+\.\d+$/.test(n));
    if (v) return v;
  } catch { /* not a folder we can read */ }
  if (win) return '?';
  const r = spawnSync(bin, ['--version'], { encoding: 'utf8', timeout: 5000 });
  return String(r.stdout || '').trim() || '?';
}

/** The PIDs of the processes whose command line has this text (their profile folder): null where that cannot be told. */
function processesWith(text) {
  if (win) {
    if (left() < 3000) return null;
    const r = spawnSync('powershell', ['-NoProfile', '-Command',
      "Get-CimInstance Win32_Process -Filter \"Name like 'chrome%'\" | ForEach-Object { \"$($_.ProcessId)`t$($_.CommandLine)\" }"],
    { encoding: 'utf8', windowsHide: true, timeout: callMs() });
    if (r.status !== 0) return null;
    return String(r.stdout || '').split(/\r?\n/).filter((l) => l.includes(text)).map((l) => Number(l.split('\t')[0]));
  }
  if (process.platform !== 'linux') return null;
  const out = [];
  for (const pid of readdirSync('/proc').filter((n) => /^\d+$/.test(n))) {
    try { if (readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes(text)) out.push(Number(pid)); } catch { /* gone */ }
  }
  return out;
}

function killAll(proc, dir) {
  if (win && proc?.pid) spawnSync(join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'), ['/T', '/F', '/PID', String(proc.pid)], { stdio: 'ignore', windowsHide: true, timeout: 10000 });
  try { proc?.kill('SIGKILL'); } catch { /* gone */ }
  for (const pid of processesWith(dir) || []) {
    if (win) spawnSync('taskkill', ['/F', '/PID', String(pid)], { stdio: 'ignore', windowsHide: true, timeout: 10000 });
    else try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ }
  }
}

/** One raw start of Chrome in a variant: up, exited or silent, within ms. Never leaves it running. */
async function tryVariant(bin, v, ms) {
  const base = v.temp || os.tmpdir();
  const dir = mkdtempSync(join(base, 'crundi-chrome-'));
  const args = ['--headless=new', '--disable-gpu', v.port ? '--remote-debugging-port=0' : '--remote-debugging-pipe',
    '--user-data-dir=' + dir, '--no-first-run', '--no-default-browser-check', '--disable-dev-shm-usage',
    '--disable-background-networking', '--disable-extensions', '--mute-audio',
    '--enable-logging=stderr', '--v=1', ...(v.flags || []), 'about:blank'];
  const t0 = Date.now();
  let proc;
  try { proc = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'], windowsHide: true }); } catch (err) { return { how: `could not be run: ${err.message}`, dir }; }
  const spawnMs = Date.now() - t0;
  let err = '';
  proc.stderr.on('data', (c) => { err = (err + c.toString('utf8')).slice(-200000); });
  proc.on('error', (e) => { err += `\n[spawn error] ${e.message}`; });
  let exit = null;
  proc.on('exit', (code, sig) => { exit = { code, sig, at: Date.now() - t0 }; });
  const answered = new Promise((resolve) => {
    if (v.port) {
      const poll = async () => {
        while (exit === null && Date.now() - t0 < ms) {
          try {
            const port = readFileSync(join(dir, 'DevToolsActivePort'), 'utf8').split(/\r?\n/)[0];
            if (port) { const r = await fetch(`http://127.0.0.1:${port}/json/version`); if (r.ok) { resolve((await r.json()).Browser || 'up'); return; } }
          } catch { /* not yet */ }
          await new Promise((r) => setTimeout(r, 100));
        }
      };
      poll();
    } else {
      const [, , , to, from] = proc.stdio;
      let buf = '';
      from.on('data', (c) => { buf += c.toString('utf8'); const i = buf.indexOf('\0'); if (i >= 0) { try { resolve(JSON.parse(buf.slice(0, i)).result?.product || 'up'); } catch { resolve('up'); } } });
      from.on('error', () => {});
      to.on('error', () => {});
      to.write(JSON.stringify({ id: 1, method: 'Browser.getVersion' }) + '\0');
    }
  });
  const product = await Promise.race([answered, new Promise((r) => { const t = setInterval(() => { if (exit || Date.now() - t0 >= ms) { clearInterval(t); r(null); } }, 50); })]);
  const tookMs = Date.now() - t0;
  const exitedFirst = !product && exit;
  const aliveBefore = processesWith(dir);
  killAll(proc, dir);
  await new Promise((r) => setTimeout(r, 1000));
  const leftAfter = processesWith(dir);
  const tail = err.split(/\r?\n/).filter((l) => l.trim() && !/^\s*$/.test(l)).slice(-12).map((l) => l.slice(0, 300));
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* left: said below */ }
  return {
    up: !!product, product, tookMs, spawnMs, dir,
    how: product ? `answered after ${secs(tookMs)} (${product})`
      : exitedFirst ? `exited before it answered, after ${secs(exit.at)}: code ${exit.code}${exit.sig ? ', signal ' + exit.sig : ''}`
        : `no answer within ${secs(ms)}, still running`,
    processes: aliveBefore === null ? 'not counted' : `${aliveBefore.length} of its processes at the end, ${leftAfter === null ? 'not counted how many' : leftAfter.length} left after the stop`,
    tail,
  };
}

let code = 0;
try {
  const b = await import('../src/browser-headless.js');
  const bin = NAMED && !existsSync(NAMED) ? '' : b.findChrome();
  const tmp = os.tmpdir();
  let longTmp = tmp;
  try { longTmp = realpathSync.native(tmp); } catch { /* as it is */ }
  say(`Chrome start check: ${process.platform} ${os.release()}, Node ${process.version}, ${whoAmI()}`);
  say(`  temp folder: ${tmp}${longTmp !== tmp ? ` (long name: ${longTmp})` : ''}`);
  let upModule = false;
  if (!bin) {
    say(NAMED ? `  no Chrome at ${NAMED}: nothing to start` : '  no Chrome found (CRUNDI_CHROME, Crundi\'s own, the system\'s): nothing to start');
  } else {
    say(`  Chrome: ${bin} (${versionOf(bin)})`);
    // 1. As the server starts it.
    const t0 = Date.now();
    const r = await Promise.race([
      (async () => {
        const open = await b.handle({ type: 'browserOpen', key: 'start-check', url: 'about:blank' });
        if (open.ok === false) return open;
        const ev = await b.handle({ type: 'browserEval', key: 'start-check', code: '6 * 7' });
        return { ...ev, ok: ev.ok !== false && JSON.stringify(ev).includes('42') };
      })(),
      new Promise((r) => setTimeout(() => r({ ok: false, error: `no page within ${secs(Math.min(left(), 150000))}` }), Math.min(left(), 150000))),
    ]);
    const took = Date.now() - t0;
    const sandbox = b.sandboxStatus();
    const dir = b.profilePath();
    await b.stopForExit(10000);
    const leftOver = dir ? processesWith(dir) : [];
    upModule = r.ok === true;
    say(`  through browser-headless.js: ${upModule ? `a page opened and ran a script, ${secs(took)}${sandbox.sandboxDisabled ? ', WITHOUT the sandbox' : ', sandbox on'}` : `FAILED after ${secs(took)}: ${r.error || JSON.stringify(r)}`}`);
    if (leftOver && leftOver.length) say(`  after its stop ${leftOver.length} of its processes were still running`);

    // 2. The variants, one by one, when it failed (or when asked).
    const report = [];
    if (!upModule || ALL) {
      const variants = [
        { name: 'its pipe, as the server starts it' },
        { name: 'a port instead of the pipe', port: true },
        { name: 'with --do-not-de-elevate', flags: ['--do-not-de-elevate'] },
        ...(longTmp !== tmp ? [{ name: `the profile under the temp folder's long name (${longTmp})`, temp: longTmp }] : []),
        { name: 'without the sandbox', flags: ['--no-sandbox'] },
      ];
      // What a variant's counting and stopping takes besides its own wait (on Windows, two PowerShell calls and taskkill).
      const AROUND_MS = win ? 20000 : 2000;
      for (const [i, v] of variants.entries()) {
        // What is left is shared out among the variants still to try (each at most a minute), so each one is tried.
        const ms = Math.min(60000, Math.floor((left() - 10000) / (variants.length - i)) - AROUND_MS);
        if (ms < 3000) { say(`  ${v.name}: not tried, out of time`); continue; }
        const o = await tryVariant(bin, v, ms);
        report.push({ v, o });
        say(`  ${v.name}: ${o.how}; spawn() took ${secs(o.spawnMs || 0)}; ${o.processes || ''}`);
        if (!o.up) for (const l of o.tail || []) say(`      | ${l}`);
      }
    }
  }
  // On GitHub: one that does not start, or none found, says so just as loudly, and the suites after it SKIP.
  {
    if (process.env.GITHUB_ACTIONS === 'true') {
      if (upModule) {
        if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'chrome=ok\n');
      } else {
        if (process.env.GITHUB_ENV) appendFileSync(process.env.GITHUB_ENV, 'CRUNDI_NO_CHROME=1\n');
        if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'chrome=none\n');
        const esc = (s) => s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
        const title = bin ? 'A real Chrome did not start' : 'No Chrome found';
        console.log(`::warning title=${title}: the UI suites SKIP (NOT verified here)::${esc(lines.join('\n'))}`);
      }
    }
  }
} catch (err) {
  say(`chrome-start-check itself failed: ${err && err.stack || err}`);
  code = 1;
} finally {
  try { rmSync(data, { recursive: true, force: true }); } catch { /* best effort */ }
  say(`(${secs(Date.now() - T0)} in all)`);
  if (REPORT) writeFileSync(REPORT, lines.join('\n') + '\n');
}
process.exit(code);
