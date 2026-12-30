// H step 1 (card c25e37086107458f): why headless Chrome does not start on Windows.
// Run in the VM with a portable Node:  node probe.mjs <out.json> <chrome.exe>...
// Layout beside it: src/ (this tree's browser-headless.js and what it imports, as they are), node_modules/dotenv.
// Each case gets a fresh profile folder and is stopped by its own PID.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const [OUT, ...BINS] = process.argv.slice(2);
const results = [];
const realHome = process.env.HOME, realProfile = process.env.USERPROFILE;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const tail = (s, n = 1500) => String(s || '').slice(-n);

const ARGS = (dir, { pipe = true, noSandbox = false } = {}) => [
  ...(noSandbox ? ['--no-sandbox'] : []),
  '--headless=new', '--disable-gpu', pipe ? '--remote-debugging-pipe' : '--remote-debugging-port=0',
  '--user-data-dir=' + dir, '--no-first-run', '--no-default-browser-check', '--disable-dev-shm-usage',
  '--disable-background-networking', '--disable-extensions', '--mute-audio',
  '--host-resolver-rules=' + ['169.254.*', '[fe80:*]', '[fd00:ec2:*]', 'metadata.google.internal'].map((h) => `MAP ${h} ~NOTFOUND`).join(', '),
  'about:blank',
];

function killTree(pid) {
  if (!pid) return;
  if (process.platform !== 'win32') { try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ } return; }
  try { spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* gone */ }
}

/** A raw start: the module's own spawn, or with a variation; time to the first CDP answer. */
async function raw(name, bin, { pipe = true, stdio = 'ignore', fds = 'pipe', limit = 90000, env = {}, noSandbox = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'probe-chrome-'));
  const t0 = Date.now();
  const io = [stdio === 'pipe' ? 'pipe' : 'ignore', stdio === 'pipe' ? 'pipe' : 'ignore', stdio === 'pipe' ? 'pipe' : 'ignore'];
  const opts = { stdio: pipe ? [...io, fds, fds] : io, detached: false, env: { ...process.env, ...env } };
  let proc, err = '', out = '', spawnError = '';
  try { proc = spawn(bin, ARGS(dir, { pipe, noSandbox }), opts); } catch (e) { spawnError = String(e); }
  const r = { name, bin, pipe, stdio, env: Object.keys(env), noSandbox, pid: proc?.pid || 0 };
  if (!proc?.pid) { r.result = 'no process: ' + spawnError; results.push(r); return r; }
  proc.on('error', (e) => { spawnError = String(e); });
  proc.stderr?.on('data', (d) => { err += d; });
  proc.stdout?.on('data', (d) => { out += d; });
  let exit = null;
  proc.on('exit', (code, sig) => { exit = { code, sig, at: Date.now() - t0 }; });
  const answer = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ up: false, why: 'no answer in ' + limit + ' ms' }), limit);
    const done = (x) => { clearTimeout(timer); resolve(x); };
    proc.on('exit', () => setTimeout(() => done({ up: false, why: 'exited' }), 200));
    if (pipe) {
      const [, , , to, from] = proc.stdio;
      let buf = '';
      from.on('data', (c) => { buf += c.toString('utf8'); const i = buf.indexOf('\0'); if (i >= 0) done({ up: true, first: buf.slice(0, Math.min(i, 300)) }); });
      from.on('error', (e) => { r.fromError = String(e); });
      to.on('error', (e) => { r.toError = String(e); });
      try { to.write(JSON.stringify({ id: 1, method: 'Browser.getVersion' }) + '\0'); } catch (e) { r.writeError = String(e); }
    } else {
      const look = setInterval(() => {
        const m = err.match(/DevTools listening on (ws:\/\/\S+)/);
        let port = '';
        try { port = readFileSync(join(dir, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch { /* not yet */ }
        if (m || port) {
          clearInterval(look);
          const p = port || new URL(m[1]).port;
          fetch(`http://127.0.0.1:${p}/json/version`).then((x) => x.json()).then((j) => done({ up: true, first: j.Browser }), (e) => done({ up: false, why: 'port seen, /json/version: ' + e }));
        }
      }, 100);
      proc.on('exit', () => clearInterval(look));
    }
  });
  r.ms = Date.now() - t0;
  Object.assign(r, answer, { exit, stderr: tail(err), stdout: tail(out, 400), spawnError });
  try { r.profile = readdirSync(dir).slice(0, 30); } catch { /* none */ }
  killTree(proc.pid);
  await new Promise((res) => setTimeout(res, 1500));
  try { rmSync(dir, { recursive: true, force: true }); } catch (e) { r.profileLeft = String(e).slice(0, 200); }
  results.push(r);
  log(name, r.up ? `UP in ${r.ms} ms` : `NOT UP (${r.why}) after ${r.ms} ms`, r.exit ? JSON.stringify(r.exit) : '', r.stderr ? 'stderr: ' + r.stderr.slice(-300).replace(/\s+/g, ' ') : '');
  return r;
}

/** The tree's module as it is: CRUNDI_CHROME set, a page opened, then stopped. */
async function viaModule(name, bin, { asTests = true } = {}) {
  const tmp = mkdtempSync(join(tmpdir(), 'probe-mod-'));
  if (asTests) { process.env.HOME = tmp; process.env.USERPROFILE = tmp; }
  else { process.env.HOME = realHome || ''; if (!realHome) delete process.env.HOME; process.env.USERPROFILE = realProfile; }
  process.env.CRUNDI_DATA_DIR = join(tmp, 'data');
  process.env.CRUNDI_CHROME = bin;
  const t0 = Date.now();
  const m = await import(`./src/browser-headless.js?case=${encodeURIComponent(name)}`);
  const r = { name, bin, module: true, asTests };
  r.open = await m.handle({ type: 'browserOpen', key: 'probe', url: 'about:blank' });
  r.ms = Date.now() - t0;
  r.sandbox = m.sandboxStatus();
  if (r.open?.ok) r.eval = await m.handle({ type: 'browserEval', key: 'probe', code: 'navigator.userAgent' });
  try { await m.handle({ type: 'browserClose', key: 'probe' }); } catch { /* none */ }
  try { await m.stopForExit(6000); } catch (e) { r.stopError = String(e); }
  process.env.HOME = realHome || ''; if (!realHome) delete process.env.HOME; process.env.USERPROFILE = realProfile;
  try { rmSync(tmp, { recursive: true, force: true }); } catch { /* left */ }
  results.push(r);
  log(name, r.open?.ok ? `UP in ${r.ms} ms` : `NOT UP: ${r.open?.error} after ${r.ms} ms`, JSON.stringify(r.sandbox));
  return r;
}

const save = () => writeFileSync(OUT, JSON.stringify({ node: process.version, platform: process.platform, arch: process.arch, home: realHome || null, userprofile: realProfile, tmp: tmpdir(), results }, null, 2));
try {
  for (const bin of BINS) {
    if (!existsSync(bin)) { results.push({ name: 'missing', bin }); continue; }
    const tag = bin.includes('headless-shell') ? 'shell' : bin.includes('Program Files') ? 'installed' : 'cft';
    // The tree's module, as the tests run it, and with the real profile.
    await viaModule(`${tag}: module, HOME and USERPROFILE as the tests set them`, bin, { asTests: true }); save();
    await viaModule(`${tag}: module, the real HOME and USERPROFILE`, bin, { asTests: false }); save();
    // Its spawn, alone, with longer to answer (a slow start, or none at all).
    await raw(`${tag}: pipe, as the module spawns it, 90 s`, bin, { pipe: true, stdio: 'ignore' }); save();
    await raw(`${tag}: pipe, stderr read`, bin, { pipe: true, stdio: 'pipe' }); save();
    // The port instead of the pipe: the same Chrome, the same flags otherwise.
    await raw(`${tag}: port, stderr read`, bin, { pipe: false, stdio: 'pipe' }); save();
    // HOME and USERPROFILE pointed at a temp folder, the pipe, stderr read.
    const t = mkdtempSync(join(tmpdir(), 'probe-home-'));
    await raw(`${tag}: pipe, stderr read, HOME and USERPROFILE as the tests set them`, bin, { pipe: true, stdio: 'pipe', env: { HOME: t, USERPROFILE: t } }); save();
    rmSync(t, { recursive: true, force: true });
  }
} catch (e) { results.push({ name: 'the probe itself', error: String(e.stack || e) }); }
save();
log('done:', OUT);
process.exit(0);
