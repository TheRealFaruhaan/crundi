#!/usr/bin/env node
/**
 * test-update-native.mjs: an update must not install native modules that do
 * not load.
 *
 * 1.21.8-dev.11's Linux tarball carried a node-pty built against a newer glibc
 * than Ubuntu 24.04 has. The Node ABI matched, so install.sh trusted it, the
 * update went in, and no terminal or shell would open afterwards.
 *
 * Now install.sh loads the bundled modules from the unpacked copy first
 * (scripts/check-native.mjs), rebuilds one that does not load, and stops with
 * the install untouched if that does not help; the update script says where it
 * stopped, and the server shows why and lets the update be tried again.
 *
 * The live runs use install.sh itself and the real update script, on small
 * stand-in trees under the temp folder (a stub node-pty, never a copy of
 * node_modules), with a restart command that restarts nothing. Everything made
 * here is removed at the end, pass or fail.
 *
 * Run: node scripts/test-update-native.mjs
 */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkNative, loadError, loadModule, NATIVE_MODULES } from './check-native.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'crundi-native-'));
process.env.DATA_DIR = join(tmp, 'data');
// The update script unpacks into the temp folder as crundi-update-<version>,
// and every Crundi that starts on this machine sweeps the shared temp folder
// for folders of that name. So everything below gets a temp folder inside this
// test's own, where no other process looks (and install.sh's and npm's
// temporary files land there too, to be removed with the rest).
const ownTmp = join(tmp, 'tmp');
mkdirSync(ownTmp);
process.env.TMPDIR = process.env.TEMP = process.env.TMP = ownTmp;

let failed = 0;
const ok = (c, l, extra = '') => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (c || !extra ? '' : ' -> ' + extra)); if (!c) failed++; };
// Folders the update script makes in the temp folder; removed at the end too.
const workDirs = [];

async function main() {
  const su = await import('../src/server-update.js');

  // ─── Which modules, and which failures stop an install ───
  ok(NATIVE_MODULES.find(m => m.name === 'node-pty')?.required === true, 'node-pty must load: no terminal opens without it');
  ok(['node-screenshots', 'onnxruntime-node'].every(n => NATIVE_MODULES.some(m => m.name === n && !m.required)), 'screen capture and the voice runtime are checked as well');

  const fake = (table) => (dir, name) => table[dir]?.[name] || { status: 'ok', error: '' };
  const broke = { status: 'failed', error: 'version `GLIBC_2.42\' not found' };
  let r = checkNative({ root: 'new', load: fake({}) });
  ok(r.ok && r.results.every(x => x.status === 'ok' && !x.fatal), 'a tree whose modules all load passes');
  r = checkNative({ root: 'new', load: fake({ new: { 'node-pty': broke } }) });
  ok(!r.ok && r.results.find(x => x.name === 'node-pty').fatal, 'node-pty not loading stops the install');
  r = checkNative({ root: 'new', load: fake({ new: { 'node-pty': { status: 'absent', error: 'it is not in node_modules' } } }) });
  ok(!r.ok, 'so does node-pty not being there at all');
  r = checkNative({ root: 'new', load: fake({ new: { 'node-screenshots': broke } }) });
  ok(r.ok && r.results.find(x => x.name === 'node-screenshots').status === 'failed', 'screen capture not loading is reported and does not stop a fresh install (a server with no display runs without it)');
  r = checkNative({ root: 'new', installed: 'old', load: fake({ new: { 'node-screenshots': broke }, old: { 'node-screenshots': broke } }) });
  ok(r.ok, 'nor an update where it does not work today either');
  r = checkNative({ root: 'new', installed: 'old', load: fake({ new: { 'node-screenshots': broke } }) });
  const lost = r.results.find(x => x.name === 'node-screenshots');
  ok(!r.ok && lost.fatal && lost.lost && /installed version/.test(lost.error), 'an update that would take away a module that works today is stopped', lost.error);
  r = checkNative({ root: 'same', installed: 'same', load: fake({ same: { 'onnxruntime-node': broke } }) });
  ok(r.ok, 'installing a folder onto itself compares it with nothing');
  r = checkNative({ root: 'new', strict: true, load: fake({ new: { 'onnxruntime-node': broke } }) });
  ok(!r.ok, 'a release build is strict: every module it ships must load');
  r = checkNative({ root: 'new', strict: true, load: fake({ new: { sharp: { status: 'absent', error: 'it is not in node_modules' } } }) });
  ok(r.ok, 'an optional module that was not installed is not a failure, even then');

  ok(/GLIBC_2\.42/.test(loadError('node:internal/modules/cjs/loader:1920\n  return process.dlopen(module, path.toNamespacedPath(filename));\n                 ^\n\nError: /lib/x86_64-linux-gnu/libc.so.6: version `GLIBC_2.42\' not found (required by /x/pty.node)\n    at Object..node (node:internal/modules/cjs/loader:1920:18)\n'))
    && !/^Error/.test(loadError('Error: boom\n    at x')), 'the reason shown is the error line, not the stack around it');

  // A real load, both ways, on a stub: no native code needed to prove the wiring.
  const stub = join(tmp, 'stub');
  mkdirSync(join(stub, 'node_modules', 'works'), { recursive: true });
  writeFileSync(join(stub, 'node_modules', 'works', 'index.js'), 'module.exports = 1;');
  mkdirSync(join(stub, 'node_modules', 'broken'), { recursive: true });
  writeFileSync(join(stub, 'node_modules', 'broken', 'index.js'), 'module.exports = require("./addon.node");');
  writeFileSync(join(stub, 'node_modules', 'broken', 'addon.node'), 'this is not a native module');
  ok(loadModule(stub, 'works').status === 'ok', 'a module that loads is ok');
  const b = loadModule(stub, 'broken');
  ok(b.status === 'failed' && b.error.length > 0 && !/\n/.test(b.error), 'a native file that cannot be loaded fails, with the loader\'s reason on one line', b.error);
  ok(loadModule(stub, 'nowhere').status === 'absent', 'a module that is not in the tree is absent, not looked for further up');
  // node-pty's own loader reports the last place it looked, not why the file it has did not load.
  mkdirSync(join(stub, 'node_modules', 'hides', 'build'), { recursive: true });
  writeFileSync(join(stub, 'node_modules', 'hides', 'index.js'), 'try { require("./build/addon.node"); } catch { throw new Error("Cannot find module ./prebuilds/linux-x64/addon.node"); }');
  writeFileSync(join(stub, 'node_modules', 'hides', 'build', 'addon.node'), 'not a native module either');
  const hidden = loadModule(stub, 'hides'), shown = loadModule(stub, 'hides', 'build/addon.node');
  ok(/Cannot find module/.test(hidden.error) && shown.status === 'failed' && !/Cannot find module/.test(shown.error) && /addon\.node/.test(shown.error),
    'where a module hides why its native file failed, loading that file itself gives the reason', `${hidden.error} | ${shown.error}`);
  ok(NATIVE_MODULES.find(m => m.name === 'node-pty').binary === 'build/Release/pty.node', 'node-pty is one of those');
  if (existsSync(join(root, 'node_modules', 'node-pty', 'package.json'))) {
    const real = checkNative({ root });
    ok(real.results.find(x => x.name === 'node-pty').status === 'ok', 'this checkout\'s own node-pty loads', JSON.stringify(real.results.find(x => x.name === 'node-pty')));
  } else {
    console.log('SKIP  no node_modules in this checkout to load node-pty from');
  }

  // ─── The update script and the reason it leaves ───
  const text = su.updateScript({ version: '9.9.9', assetName: 'crundi-server-linux-x64-9.9.9.tar.gz', url: 'https://example.invalid/pkg.tar.gz', work: '/tmp/crundi-update-9.9.9', logFile: '/tmp/x/update.log', root: '/opt/crundi' });
  ok(/trap '.*failed while \$STAGE.*' EXIT/.test(text), 'the update script says where it stopped, whatever stops it');
  ok(/bash scripts\/install\.sh --no-service --prefix "\/opt\/crundi"/.test(text) && text.indexOf('install.sh') < text.indexOf('systemctl restart crundi'), 'it installs, then restarts');
  ok(!/systemctl/.test(su.updateScript({ version: '9.9.9', assetName: 'a', url: 'u', work: '/tmp/w', logFile: '/tmp/l', root: '/r', restartCmd: 'echo no-restart' })), 'a test can swap the restart for something harmless');

  const sh = readFileSync(join(root, 'scripts', 'install.sh'), 'utf8').replace(/\r\n/g, '\n');
  const checkAt = sh.indexOf('PROBLEMS="$(native_problems "$SRC" "$PREFIX")"');
  const installAt = sh.indexOf('\n# ─── Install ───');
  ok(checkAt > 0 && installAt > checkAt && sh.indexOf('mkdir -p "$PREFIX"') > installAt, 'install.sh loads the bundled modules before the first thing it writes to the prefix');

  const log = [
    '=== 2026-12-01T10:00:00+00:00 updating to 1.21.8-dev.10 ===', 'installing into /opt/crundi', 'restarting', '=== done ===',
    '=== 2026-12-09T10:00:00+00:00 updating to 1.21.8-dev.11 ===', 'downloading crundi-server-linux-x64-1.21.8-dev.11.tar.gz', 'installing into /opt/crundi',
    '\u001b[36m›\u001b[0m Node v22.11.0',
    '\u001b[33m!\u001b[0m Bundled node-pty does not load with this Node: version `GLIBC_2.42\' not found',
    '\u001b[31m✗\u001b[0m Not installing: these native modules do not load on this system, and rebuilding them from source did not help:',
    '     node-pty: /lib/x86_64-linux-gnu/libc.so.6: version `GLIBC_2.42\' not found (required by /tmp/x/pty.node)',
    '   Nothing in /opt/crundi was changed, so the version already installed keeps working.',
    '=== failed while installing (exit 1) ===', '',
  ].join('\n');
  const why = su.failureFromLog(log);
  ok(/^The update stopped while installing: Not installing:/.test(why) && /node-pty: .*GLIBC_2\.42/.test(why) && /keeps working\.$/.test(why) && !/\u001b|\n/.test(why),
    'a stopped update\'s reason is the installer\'s own words, on one line, without colour codes', why);
  ok(su.failureFromLog(log.split('\n').slice(0, 4).join('\n')) === '', 'an update that finished has no failure');
  ok(su.failureFromLog(log.split('\n').slice(0, 7).join('\n')) === '', 'nor has one that is still running');
  ok(/while downloading x\.tar\.gz: curl: \(22\)/.test(su.failureFromLog('=== t updating to 2.0.0 ===\ndownloading x.tar.gz\ncurl: (22) The requested URL returned error: 404\n=== failed while downloading x.tar.gz (exit 22) ===\n')),
    'without an installer error the last line printed is the reason');
  ok(su.status().failure === null && su.status().applying === false, 'a server that has not tried an update reports no failure');
  // The reason is the server's whole sentence. A client that put its own "was
  // not installed" in front would be wrong for an update that did install and
  // only needs a restart.
  const page = readFileSync(join(root, 'app', 'vendor', 'crundi-settings.js'), 'utf8');
  const app = readFileSync(join(root, 'android', 'app', 'src', 'main', 'java', 'mv', 'obitech', 'crundi', 'ui', 'operations', 'SettingsServer.kt'), 'utf8');
  ok(/text: u\.failure\.reason \}/.test(page) && !/was not installed/.test(page), 'the web page shows the reason as it is, with no sentence of its own in front');
  ok(/failed = u\.failure\?\.reason/.test(app) && /DsAlertLine\(DsAlertTone\.Bad, failed\)/.test(app) && !/was not installed/.test(app), 'and so does the Android app');
  const cv = await import('../src/client-version.js');
  ok(cv.CAPABILITIES.includes('update-failure'), 'the server tells clients it reports why an update stopped');

  if (process.platform !== 'linux') {
    console.log('SKIP  running install.sh and the update script needs Linux');
    return;
  }
  const which = (name) => { const w = spawnSync('bash', ['-c', `command -v ${name}`], { encoding: 'utf8' }); return w.status === 0 ? w.stdout.trim() : ''; };
  if (!which('bash') || !which('npm')) { console.log('SKIP  no bash or npm here'); return; }
  // Rebuilding from source needs a compiler; install.sh stops for want of one
  // before it gets to the rebuild, so the cases that reach it are skipped
  // where there is none. (The no-compiler cases below run everywhere.)
  const toolchain = !!(which('python3') && which('make') && (which('c++') || which('g++')));
  if (!toolchain) console.log('SKIP  no python3, make and C++ compiler here: the cases that rebuild a module from source are not run');

  // ─── install.sh, for real, on stand-in trees ───
  const HOME = join(tmp, 'home');
  mkdirSync(HOME, { recursive: true });
  const env = { ...process.env, HOME, XDG_CONFIG_HOME: join(tmp, 'config'), npm_config_cache: join(tmp, 'npm-cache'), npm_config_update_notifier: 'false', npm_config_fund: 'false', npm_config_audit: 'false' };
  const CONFIG = join(tmp, 'config', 'crundi');

  // A release tree in miniature. `pty`: 'good' loads, 'junk' has a native
  // file that cannot be loaded; `fix` is what "npm rebuild node-pty" runs.
  const stubModule = (base, name, kind, fix = 'exit 1') => {
    const dir = join(base, 'node_modules', name);
    mkdirSync(join(dir, 'build', 'Release'), { recursive: true });
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, version: '1.0.0', main: 'index.js', scripts: { install: fix } }));
    writeFileSync(join(dir, 'index.js'), kind === 'good' ? 'module.exports = {};' : 'module.exports = require("./build/Release/addon.node");');
    if (kind !== 'good') writeFileSync(join(dir, 'build', 'Release', 'addon.node'), 'built against a glibc this system does not have');
  };
  const makeTree = (dir, version, { pty = 'good', fix, shots = '' } = {}) => {
    mkdirSync(join(dir, 'scripts'), { recursive: true });
    mkdirSync(join(dir, 'src'), { recursive: true });
    for (const f of ['install.sh', 'check-native.mjs']) copyFileSync(join(root, 'scripts', f), join(dir, 'scripts', f));
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'crundi', version, dependencies: { 'node-pty': '1.0.0' } }));
    writeFileSync(join(dir, 'src', 'index.js'), `// ${version}\n`);
    writeFileSync(join(dir, '.prebuilt'), process.versions.modules + '\n');
    stubModule(dir, 'node-pty', pty, fix);
    if (shots) stubModule(dir, 'node-screenshots', shots);
    return dir;
  };
  // What is installed now: version 1.0.0, with a file the next release drops.
  const makePrefix = (dir, { shots = '' } = {}) => {
    makeTree(dir, '1.0.0', { shots });
    writeFileSync(join(dir, 'node_modules', 'node-pty', 'old-marker.js'), 'old');
    return dir;
  };
  const digest = (dir) => {
    const h = createHash('sha256');
    const walk = (d, rel) => {
      for (const name of readdirSync(d).sort()) {
        const p = join(d, name), st = statSync(p);
        h.update(`${rel}/${name}:${st.isDirectory() ? 'd' : st.size}\n`);
        if (st.isDirectory()) walk(p, `${rel}/${name}`); else h.update(readFileSync(p));
      }
    };
    walk(dir, '');
    return h.digest('hex');
  };
  const install = (src, prefix, extraEnv = {}) => {
    const run = spawnSync('bash', [join(src, 'scripts', 'install.sh'), '--no-service', '--no-browser', '--prefix', prefix], { encoding: 'utf8', env: { ...env, ...extraEnv }, timeout: 180000 });
    return { status: run.status, out: (run.stdout || '') + (run.stderr || '') };
  };
  const version = (prefix) => JSON.parse(readFileSync(join(prefix, 'package.json'), 'utf8')).version;
  let n = 0;
  const pair = (srcOpts, prefixOpts) => { n++; return [makeTree(join(tmp, `src${n}`), '2.0.0', srcOpts), makePrefix(join(tmp, `prefix${n}`), prefixOpts)]; };

  // (a) A good release goes in.
  let [src, prefix] = pair();
  let run = install(src, prefix);
  ok(run.status === 0 && version(prefix) === '2.0.0', 'a release whose modules load is installed', run.out.trim().slice(-400));
  ok(/they load here/.test(run.out) && !existsSync(join(prefix, 'node_modules', 'node-pty', 'old-marker.js')), 'its modules were loaded first, then swapped in whole');

  let before;
  if (toolchain) {
  // (b) node-pty cannot load and cannot be rebuilt: nothing is touched.
  [src, prefix] = pair({ pty: 'junk', fix: 'exit 1' });
  rmSync(CONFIG, { recursive: true, force: true });
  before = digest(prefix);
  run = install(src, prefix);
  ok(run.status !== 0, 'a release whose node-pty does not load, and will not rebuild, is refused');
  ok(digest(prefix) === before && version(prefix) === '1.0.0', 'and the install is byte for byte what it was');
  ok(!existsSync(CONFIG), 'it stopped before the install step began');
  ok(/Bundled node-pty does not load with this Node/.test(run.out) && /Not installing/.test(run.out) && /node-pty: /.test(run.out) && /keeps working/.test(run.out),
    'it says which module, why, and that the installed version keeps working', run.out.trim().slice(-500));
  ok(readdirSync(prefix).filter(x => /^node_modules\./.test(x)).length === 0, 'no staging copy is left in the prefix');

  // (c) node-pty does not load as shipped, and rebuilding it from source fixes it.
  [src, prefix] = pair({ pty: 'junk', fix: 'node -e "require(\'fs\').writeFileSync(\'index.js\', \'module.exports = { rebuilt: true };\')"' });
  run = install(src, prefix);
  ok(run.status === 0 && version(prefix) === '2.0.0', 'a release whose node-pty loads once rebuilt from source is installed', run.out.trim().slice(-500));
  ok(/Rebuilding node-pty from source/.test(run.out) && /Rebuilt node-pty from source; it loads now/.test(run.out), 'and the log says it was rebuilt');
  ok(loadModule(prefix, 'node-pty').status === 'ok' && /rebuilt/.test(readFileSync(join(prefix, 'node_modules', 'node-pty', 'index.js'), 'utf8')), 'the rebuilt module is the one installed, and it loads');
  }

  // A PATH with what install.sh needs and no compiler, make or package manager.
  const bin = join(tmp, 'bin');
  mkdirSync(bin);
  for (const tool of ['bash', 'id', 'dirname', 'cat', 'tr', 'awk', 'mkdir', 'cp', 'rm', 'mv', 'find', 'chmod', 'grep', 'cut', 'sed', 'tail', 'mktemp']) {
    const at = which(tool);
    if (at) symlinkSync(at, join(bin, tool));
  }
  symlinkSync(process.execPath, join(bin, 'node'));
  const bare = { PATH: bin };

  // (d) The same broken node-pty on a machine with no compiler.
  [src, prefix] = pair({ pty: 'junk', fix: 'exit 0' });
  before = digest(prefix);
  run = install(src, prefix, bare);
  ok(run.status !== 0 && digest(prefix) === before, 'with no compiler to rebuild it, the release is refused and the install left alone', run.out.trim().slice(-400));
  ok(/Missing build tools:.*g\+\+/.test(run.out) && /node-pty/.test(run.out), 'and the reason names node-pty and the tools that are missing', run.out.trim().slice(-400));

  // (e) Screen capture does not load, as on a server with no display
  // libraries. It never worked here, so it must not hold the update back, and
  // must not ask for a compiler.
  [src, prefix] = pair({ shots: 'junk' });
  run = install(src, prefix, bare);
  ok(run.status === 0 && version(prefix) === '2.0.0', 'a module the server runs without does not stop the update, compiler or not', run.out.trim().slice(-500));
  ok(/node-screenshots does not load here/.test(run.out), 'but the log says it does not load');

  // (f) The same, where screen capture works in the installed version: the
  // update would take it away, so it is refused, with or without a compiler.
  [src, prefix] = pair({ shots: 'junk' }, { shots: 'good' });
  before = digest(prefix);
  run = install(src, prefix);
  ok(run.status !== 0 && digest(prefix) === before, 'an update that would lose a module that works today is refused, install untouched', run.out.trim().slice(-400));
  ok(/node-screenshots.*works in the installed version/.test(run.out), 'and says that is why', run.out.trim().slice(-400));
  [src, prefix] = pair({ shots: 'junk' }, { shots: 'good' });
  before = digest(prefix);
  run = install(src, prefix, bare);
  ok(run.status !== 0 && digest(prefix) === before && /node-screenshots/.test(run.out), 'the same on a machine with no compiler', run.out.trim().slice(-400));

  // ─── The whole update, script and server state ───
  if (!which('curl') || !which('tar')) { console.log('SKIP  no curl or tar for the update script'); return; }
  Object.assign(process.env, { HOME: env.HOME, XDG_CONFIG_HOME: env.XDG_CONFIG_HOME, npm_config_cache: env.npm_config_cache, npm_config_update_notifier: 'false' });
  const pack = (tree, name) => {
    const stage = join(tmp, `pack-${name}`);
    mkdirSync(stage);
    const t = spawnSync('bash', ['-c', 'mv "$1" "$2/crundi" && tar czf "$3" -C "$2" crundi && rm -rf "$2"', 'pack', tree, stage, join(tmp, `${name}.tar.gz`)], { encoding: 'utf8' });
    if (t.status !== 0) throw new Error('could not pack the stand-in release: ' + t.stderr);
    return join(tmp, `${name}.tar.gz`);
  };
  const update = (ver, tarball, prefixDir) => new Promise((resolve, reject) => {
    const work = join(tmpdir(), `crundi-update-${ver}`);
    workDirs.push(work);
    ok(work.startsWith(ownTmp + '/'), `update ${ver}: its work folder is inside this test's own temp folder, out of reach of another Crundi's sweep`, work);
    const restartCmd = 'echo "restart skipped by the test"';
    const made = su.updateScript({ version: ver, assetName: 'pkg.tar.gz', url: 'file://' + tarball, work, logFile: join(process.env.DATA_DIR, 'update.log'), root: prefixDir, restartCmd });
    // The real restart command would restart the Crundi this test runs on.
    if (/systemctl/.test(made)) return reject(new Error('refusing to run an update script that restarts a service'));
    // The script is detached and unref'd (it has to outlive a real server), so
    // this timer is also what keeps the test alive until it ends.
    const giveUp = setTimeout(() => reject(new Error('the update script did not finish in two minutes')), 120000);
    const started = su.startUpdate({ version: ver, asset: { name: 'pkg.tar.gz', browser_download_url: 'file://' + tarball } },
      { root: prefixDir, restartCmd, onEnd: (code) => { clearTimeout(giveUp); resolve({ code, work }); } });
    if (!started.ok) { clearTimeout(giveUp); return reject(new Error(started.error)); }
    ok(su.status().applying === true && su.status().failure === null, `update ${ver}: it is running, and an earlier failure is cleared`);
  });

  // A unique version each run, so the script's work folder in the temp folder is this test's own.
  const tag = `0.0.${process.pid}`;
  [src, prefix] = pair({ pty: 'junk', fix: 'exit 1' });
  let tarball = pack(src, 'broken');
  before = digest(prefix);
  let done = await update(`${tag}-broken`, tarball, prefix);
  let st = su.status();
  ok(done.code !== 0 && digest(prefix) === before, 'an update whose node-pty does not load leaves the installed version exactly as it was');
  ok(st.applying === false, 'the server no longer says an update is running, so it can be tried again');
  ok(st.failure && st.failure.version === `${tag}-broken` && st.failure.reason.startsWith(`The update to ${tag}-broken was not installed. The update stopped while installing: `) && /node-pty/.test(st.failure.reason),
    'and Settings is told, in one whole sentence, that it was not installed and why', JSON.stringify(st.failure));
  ok(/=== failed while installing \(exit \d+\) ===/.test(su.readLog()), 'the log ends with where it stopped');
  ok(!existsSync(done.work), 'the download and its unpacked copy were removed');

  [src, prefix] = pair();
  tarball = pack(src, 'good');
  done = await update(`${tag}-good`, tarball, prefix);
  st = su.status();
  ok(done.code === 0 && version(prefix) === '2.0.0', 'an update whose modules load is installed', su.readLog().slice(-600));
  ok(/restart skipped by the test/.test(su.readLog()) && /=== done ===\s*$/.test(su.readLog()), 'and reaches the restart');
  ok(st.applying === false && st.failure && st.failure.reason === `Version ${tag}-good is installed, but Crundi could not restart itself. Restart it to finish the update.`,
    'a server still running after that says it is installed and needs restarting by hand', JSON.stringify(st.failure));
  ok(!/was not installed/.test(st.failure.reason), 'and does not call an update that IS installed "not installed"', st.failure.reason);
  ok(!existsSync(done.work), 'its download was removed as well');
}

try {
  await main();
} catch (err) {
  console.log('FAIL  ' + (err?.stack || err));
  failed++;
} finally {
  for (const d of [tmp, ...workDirs]) rmSync(d, { recursive: true, force: true });
}

console.log(failed ? `\n${failed} update check(s) failed` : '\nAll update checks passed');
process.exit(failed ? 1 : 0);
