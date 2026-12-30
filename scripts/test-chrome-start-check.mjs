#!/usr/bin/env node
/**
 * test-chrome-start-check.mjs — scripts/chrome-start-check.mjs, the first step of the release's
 * Chrome job: a Chrome that does not start is a ::warning:: that says why (each variant tried, the end
 * of its stderr), CRUNDI_NO_CHROME=1 goes into GITHUB_ENV so the suites after it SKIP, the step itself
 * passes, it keeps to its limit, and nothing of that Chrome is left. One that starts says so, and the
 * suites then run for real.
 *
 * A stub Chrome (a node script, POSIX only: Windows does not start a script as a program) that never
 * answers, and two that only leave a mark (the inherited DATA_DIR's and .env's); none at all; the real one,
 * when this machine has one, unless CRUNDI_NO_CHROME says a real Chrome does not start here.
 *
 * Run: node scripts/test-chrome-start-check.mjs
 */
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, chmodSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let failed = 0;
const ok = (c, l, d) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (c || d === undefined ? '' : '\n      ' + String(d).slice(0, 1200))); if (!c) failed++; };
const tmp = mkdtempSync(join(tmpdir(), 'chrome-start-check-test-'));
const home = join(tmp, 'home');
const run = (env, extra = []) => {
  const e = { ...process.env, HOME: home, USERPROFILE: home, TMPDIR: tmp, TEMP: tmp, TMP: tmp, GITHUB_ACTIONS: 'true', GITHUB_ENV: join(tmp, 'env'), GITHUB_OUTPUT: join(tmp, 'out'), ...env };
  delete e.CRUNDI_NO_CHROME;
  for (const k of Object.keys(e)) if (e[k] === null) delete e[k];
  for (const f of ['env', 'out']) rmSync(join(tmp, f), { force: true });
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [join(root, 'scripts', 'chrome-start-check.mjs'), ...extra], { cwd: root, encoding: 'utf8', env: e, timeout: 200000 });
  const read = (f) => { try { return readFileSync(join(tmp, f), 'utf8'); } catch { return ''; } };
  return { ...r, ms: Date.now() - t0, env: read('env'), out: read('out') };
};

try {
  if (process.platform === 'win32') {
    console.log('SKIP  the stub Chrome: Windows does not start a script as a program (NOT verified here)');
  } else {
    const stub = join(tmp, 'stub-chrome');
    const pids = join(tmp, 'pids');
    writeFileSync(stub, `#!${process.execPath}
require('fs').appendFileSync(${JSON.stringify(pids)}, process.pid + '\\n');
process.stderr.write('[stub] starting\\n[stub] waiting for something that never comes\\n');
setInterval(() => {}, 1e6);
`);
    chmodSync(stub, 0o755);
    const r = run({ CRUNDI_CHROME: stub, CRUNDI_CHROME_START_MS: '1500' }, ['--limit-s', '60', '--report', join(tmp, 'report.txt')]);
    const out = r.stdout || '';
    const warn = out.split('\n').find((l) => l.startsWith('::warning ')) || '';
    ok(r.status === 0, 'a Chrome that does not start: the step itself passes (the release is not held up)', `${r.status} ${r.stderr}`);
    ok(/CRUNDI_NO_CHROME=1/.test(r.env), 'CRUNDI_NO_CHROME=1 goes into GITHUB_ENV, so the suites after it SKIP', r.env);
    ok(/chrome=none/.test(r.out), 'and the step says chrome=none', r.out);
    ok(warn && /did not answer within 1\.5 s/.test(warn) && /%0A/.test(warn), 'a ::warning:: on one line that says it did not answer, and in how long', warn || out);
    ok(/a port instead of the pipe/.test(warn) && /--do-not-de-elevate/.test(warn) && /without the sandbox/.test(warn) && /no answer within/.test(warn), 'with each variant tried, one by one, and how each ended', warn);
    ok(/\[stub\] waiting for something/.test(warn), 'and the end of its stderr', warn);
    ok(r.ms < 65000, 'within its limit', `${r.ms} ms`);
    ok(existsSync(join(tmp, 'report.txt')) && /through browser-headless\.js: FAILED/.test(readFileSync(join(tmp, 'report.txt'), 'utf8')), 'the whole report is in its file too', out);
    const started = readFileSync(pids, 'utf8').split('\n').filter(Boolean).map(Number);
    const alive = started.filter((p) => { try { process.kill(p, 0); return true; } catch { return false; } });
    ok(started.length >= 5 && alive.length === 0, 'none of the Chromes it started is left running', `started ${started.join(' ')}, alive ${alive.join(' ')}`);
    for (const p of alive) try { process.kill(p, 'SIGKILL'); } catch { /* gone */ }

    // The DATA_DIR and DOTENV_PATH it was started with are not its own: a Chrome kept in that data folder,
    // or named by that .env, is never the one it tries (each stub here only leaves a mark and exits).
    const marks = join(tmp, 'marks');
    const inherited = join(tmp, 'inherited-data');
    mkdirSync(join(inherited, 'chrome'), { recursive: true });
    const markStub = (file, mark) => { writeFileSync(file, `#!${process.execPath}\nrequire('fs').appendFileSync(${JSON.stringify(marks)}, ${JSON.stringify(mark + '\n')}); process.exit(3);\n`); chmodSync(file, 0o755); };
    markStub(join(inherited, 'chrome', 'chrome'), 'the inherited DATA_DIR');
    markStub(join(tmp, 'env-stub'), 'the inherited DOTENV_PATH');
    writeFileSync(join(tmp, 'inherited.env'), `CRUNDI_CHROME=${join(tmp, 'env-stub')}\n`);
    const ri = run({ CRUNDI_CHROME: null, DATA_DIR: inherited, DOTENV_PATH: join(tmp, 'inherited.env') }, ['--limit-s', '60']);
    const marked = existsSync(marks) ? readFileSync(marks, 'utf8').trim() : '';
    ok(ri.status === 0 && marked === '', 'the DATA_DIR and DOTENV_PATH it inherits are not used (no Chrome of theirs is started)', marked || ri.stdout);
  }

  // None found at all: as loud as one that does not start (a warning, and the suites SKIP).
  {
    const r = run({}, ['--chrome', join(tmp, 'nowhere', 'chrome'), '--limit-s', '30']);
    const warn = (r.stdout || '').split('\n').find((l) => l.startsWith('::warning ')) || '';
    ok(r.status === 0 && /no Chrome at /.test(r.stdout), 'no Chrome found: the step passes and says so', `${r.status} ${r.stdout}`);
    ok(/::warning title=No Chrome found/.test(warn), 'with a ::warning::', r.stdout);
    ok(/CRUNDI_NO_CHROME=1/.test(r.env) && /chrome=none/.test(r.out), 'and CRUNDI_NO_CHROME=1 in GITHUB_ENV, chrome=none', r.env + r.out);
  }
  const real = spawnSync(process.execPath, ['-e', "import('./src/browser-headless.js').then((b) => console.log(b.findChrome()))"], { cwd: root, encoding: 'utf8', env: { ...process.env, HOME: home, USERPROFILE: home, CRUNDI_DEV: '1', DATA_DIR: join(tmp, 'd'), DOTENV_PATH: join(tmp, 'no.env') } });
  if (process.env.CRUNDI_NO_CHROME === '1') console.log('SKIP  a real Chrome: CRUNDI_NO_CHROME is set, a real Chrome does not start here (NOT verified here)');
  else if (!String(real.stdout || '').trim()) console.log('SKIP  a real Chrome: none on this machine (NOT verified here)');
  else {
    const r = run({});
    ok(r.status === 0 && /a page opened and ran a script/.test(r.stdout) && !/::warning/.test(r.stdout), 'a real Chrome that starts: it says so, with no warning', r.stdout);
    ok(/chrome=ok/.test(r.out) && !/CRUNDI_NO_CHROME/.test(r.env), 'and the suites after it run for real (no CRUNDI_NO_CHROME)', r.env + r.out);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
console.log(failed ? `\n${failed} FAILED` : '\nAll passed');
process.exit(failed ? 1 : 0);
