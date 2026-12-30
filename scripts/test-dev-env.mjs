#!/usr/bin/env node
/**
 * test-dev-env.mjs — which .env a Crundi reads (src/paths.js), and where a try's seeds may write.
 *
 * Covers:
 *   - F213: a dev instance (--dev or CRUNDI_DEV=1) never reads the installed
 *     server's .env in its app folder, whether DOTENV_PATH is unset or names a
 *     file that is not there: the Telegram token in it would take the live bot.
 *     The real server still reads it, and both read a file DOTENV_PATH names;
 *   - F215: a dev instance neither applies nor uses up a restore the installed
 *     server staged, and applies its own from beside its data;
 *   - F226: the same with DATA_DIR only in its .env;
 *   - F185: scripts/try-guard.mjs follows links and, on Windows, takes a path in
 *     any letter case.
 * Everything in a temporary home folder; no server is started.
 *
 * Run: node scripts/test-dev-env.mjs
 */
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, symlinkSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';

let failed = 0;
const ok = (c, l, extra) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (!c && extra !== undefined ? `\n      ${JSON.stringify(extra)}` : '')); if (!c) failed++; };
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'dev-env-'));

// ─── The .env ───
{
  // The installed server's app folder on every platform, in this home: all three hold a token.
  const home = join(tmp, 'home');
  const LIVE = 'live-token-for-the-test';
  for (const d of [join(home, 'xdg', 'crundi'), join(home, 'appdata', 'Crundi'), join(home, 'Library', 'Application Support', 'Crundi')]) {
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, '.env'), `TELEGRAM_BOT_TOKEN=${LIVE}\nALLOWED_USERNAME=someone\n`);
  }
  const own = join(tmp, 'own.env');
  writeFileSync(own, 'TELEGRAM_BOT_TOKEN=own-token\n');
  // A child that loads config.js as the server does, and says what it took. Started from a file, so --dev is its argument.
  const probe = join(tmp, 'probe.mjs');
  writeFileSync(probe, `const { config, envPath } = await import(${JSON.stringify(pathToFileURL(join(root, 'src', 'config.js')).href)});\nconsole.log('@@' + JSON.stringify({ token: config.botToken, envPath, tg: config.telegramConfigured }));\n`);
  const run = (env, args = []) => {
    const e = { ...process.env, HOME: home, USERPROFILE: home, APPDATA: join(home, 'appdata'), XDG_CONFIG_HOME: join(home, 'xdg'), DATA_DIR: join(tmp, 'data'), ...env };
    for (const k of ['TELEGRAM_BOT_TOKEN', 'ALLOWED_USERNAME']) delete e[k];
    for (const k of ['CRUNDI_DEV', 'DOTENV_PATH']) if (!(k in env)) delete e[k];
    const out = execFileSync(process.execPath, [probe, ...args], { env: e, encoding: 'utf8' });
    return JSON.parse(out.slice(out.indexOf('@@') + 2).split(/\r?\n/)[0]);
  };
  const missing = join(tmp, 'devdata', '.env');
  const inHome = (p) => resolve(p).startsWith(resolve(home));
  for (const [how, env, args] of [['--dev', {}, ['--dev']], ['CRUNDI_DEV=1', { CRUNDI_DEV: '1' }, []]]) {
    const a = run(env, args);
    ok(a.token !== LIVE && !a.tg && !inHome(a.envPath), `F213: ${how} with DOTENV_PATH unset never reads the installed server's .env`, a);
    const b = run({ ...env, DOTENV_PATH: missing }, args);
    ok(b.token === '' && b.envPath === missing, `F213: ${how} with DOTENV_PATH naming a missing file reads none, and that file stays its own (settings are written there)`, b);
    const c = run({ ...env, DOTENV_PATH: own }, args);
    ok(c.token === 'own-token' && c.envPath === own, `F213: ${how} reads the file DOTENV_PATH names`, c);
  }
  const live = run({});
  ok(live.token === LIVE && inHome(live.envPath), 'the installed server reads its app folder\'s .env as before', live);
  ok(run({ DOTENV_PATH: missing }).token === LIVE, 'and falls back to it when DOTENV_PATH names a missing file, as before');
}

// ─── Who would bring it back ───
{
  // The live server's INVOCATION_ID, handed on by a chat of it, made a dev instance's Restart (webapp.js canRestart,
  // restartMode) run `systemctl restart crundi`: the live server.
  const probe = join(tmp, 'probe-restart.mjs');
  writeFileSync(probe, `await import(${JSON.stringify(pathToFileURL(join(root, 'src', 'restore-apply.js')).href)});\nconsole.log('@@' + ['INVOCATION_ID', 'pm_id'].filter((k) => process.env[k] !== undefined).join(','));\n`);
  const kept = (args, env = {}) => {
    const e = { ...process.env, HOME: join(tmp, 'home3'), USERPROFILE: join(tmp, 'home3'), APPDATA: join(tmp, 'home3'), XDG_CONFIG_HOME: join(tmp, 'home3'), DATA_DIR: join(tmp, 'data-r'), CRUNDI_NO_RESTORE_APPLY: '1', INVOCATION_ID: 'live', pm_id: '0' };
    delete e.CRUNDI_DEV;
    return execFileSync(process.execPath, [probe, ...args], { env: { ...e, ...env }, encoding: 'utf8' }).split('@@')[1].trim();
  };
  ok(kept(['--dev']) === '' && kept([], { CRUNDI_DEV: '1' }) === '', 'a dev instance does not take over the live server\'s service manager: its Restart never restarts the live one', [kept(['--dev']), kept([], { CRUNDI_DEV: '1' })]);
  ok(kept([]) === 'INVOCATION_ID,pm_id', 'the installed server still knows who brings it back', kept([]));
}

// ─── A staged restore ───
{
  const home = join(tmp, 'home2'), data = join(tmp, 'dev2', 'data');
  const stage = (dir, title) => {
    mkdirSync(join(dir, '.restore-staging', 'data'), { recursive: true });
    writeFileSync(join(dir, '.restore-staging', 'data', 'kanban.json'), title);
    writeFileSync(join(dir, '.restore-staging', 'READY'), '{}');
  };
  const apps = [join(home, 'xdg', 'crundi'), join(home, 'appdata', 'Crundi'), join(home, 'Library', 'Application Support', 'Crundi')];
  for (const d of apps) stage(d, 'live');
  mkdirSync(data, { recursive: true });
  // Importing restore-apply.js applies what is staged, as index.js does first thing.
  const probe = join(tmp, 'probe-restore.mjs');
  writeFileSync(probe, `await import(${JSON.stringify(pathToFileURL(join(root, 'src', 'restore-apply.js')).href)});\n`);
  const start = (dataDir, dev, dotenv = '') => {
    const e = { ...process.env, HOME: home, USERPROFILE: home, APPDATA: join(home, 'appdata'), XDG_CONFIG_HOME: join(home, 'xdg'), DATA_DIR: dataDir };
    for (const k of ['CRUNDI_DEV', 'DOTENV_PATH', 'CRUNDI_NO_RESTORE_APPLY']) delete e[k];
    if (dotenv) { e.DOTENV_PATH = dotenv; delete e.DATA_DIR; }
    execFileSync(process.execPath, [probe, ...(dev ? ['--dev'] : [])], { env: e, encoding: 'utf8' });
  };
  const kanban = (d) => existsSync(join(d, 'kanban.json')) ? readFileSync(join(d, 'kanban.json'), 'utf8') : '';
  const staged = () => apps.filter(d => existsSync(join(d, '.restore-staging', 'READY'))).length;
  start(data, true);
  ok(staged() === 3 && kanban(data) === '', 'F215: a dev start leaves a restore the installed server staged alone', { staged: staged(), kanban: kanban(data) });
  stage(data + '-app', 'dev');
  start(data, true);
  ok(kanban(data) === 'dev' && staged() === 3 && !existsSync(join(data + '-app', '.restore-staging')), 'F215: a dev instance applies its own, from beside its data', kanban(data));
  // DATA_DIR only in its .env, which nothing has read yet when a restore is applied (F226). backup.js stages in
  // <DATA_DIR>-app; the restored .env is another machine's, and keeps this one's data folder.
  const data3 = join(tmp, 'dev3', 'data'), env3 = join(tmp, 'dev3', '.env');
  stage(data3 + '-app', 'from its .env');
  mkdirSync(join(data3 + '-app', '.restore-staging', 'env'), { recursive: true });
  writeFileSync(join(data3 + '-app', '.restore-staging', 'env', '.env'), 'ALLOWED_USERNAME=someone');
  writeFileSync(env3, `DATA_DIR=${data3}\n`);
  start('', true, env3);
  ok(kanban(data3) === 'from its .env' && !existsSync(join(data3 + '-app', '.restore-staging')) && staged() === 3, 'F226: a dev instance with DATA_DIR only in its .env applies the restore it staged, and leaves the installed server\'s', { kanban: kanban(data3), staged: staged() });
  ok(readFileSync(env3, 'utf8') === `ALLOWED_USERNAME=someone\nDATA_DIR=${data3}\n`, 'F226: the restored .env keeps its data folder', readFileSync(env3, 'utf8'));
  const live = join(tmp, 'live-data');
  start(live, false);
  ok(kanban(live) === 'live' && staged() === 2, 'the installed server applies its own as before', { staged: staged(), kanban: kanban(live) });
}

// ─── The try's own folder ───
{
  const { insideTry, outsideTry } = await import('./try-guard.mjs');
  const t = join(tmp, 'try'), real = join(tmp, 'real-project');
  mkdirSync(join(t, 'devproj'), { recursive: true }); mkdirSync(real, { recursive: true });
  ok(insideTry(t, t) && insideTry(t, join(t, 'devproj')) && insideTry(t, join(t, 'not', 'made', 'yet')), 'F185: the try\'s folder, a folder in it, and one not made yet are inside');
  ok(!insideTry(t, real) && !insideTry(t, t + '-other') && !insideTry(t, join(t, '..', 'real-project')), 'F185: a folder beside it, one that only starts with its name, and a way out with .. are not');
  let links = true;
  try { symlinkSync(real, join(t, 'link'), process.platform === 'win32' ? 'junction' : 'dir'); symlinkSync(t, join(tmp, 'try-link'), process.platform === 'win32' ? 'junction' : 'dir'); }
  catch { links = false; }
  if (!links) console.log('SKIP  F185 links: this machine does not let a test make them');
  else {
    ok(!insideTry(t, join(t, 'link')) && !insideTry(t, join(t, 'link', 'new', 'folder')) && /outside this try's folder/.test(outsideTry(t, 'p', join(t, 'link'))), 'F185: a link inside the try that leads to a real project is refused, also for a folder not made yet');
    ok(insideTry(join(tmp, 'try-link'), join(t, 'devproj')) && insideTry(t, join(tmp, 'try-link', 'devproj')), 'F185: the try\'s folder reached through a link is still the try');
  }
  // A folder that does not exist, so the disk's own letter case plays no part.
  const a = join(tmp, 'No-Such-Try'), b = join(tmp, 'no-such-try', 'Proj');
  ok(insideTry(a, b, { platform: 'win32' }) && !insideTry(a, b, { platform: 'linux' }), 'F185: on Windows the letter case of a path does not matter; elsewhere it does');
}

try { rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* a temp folder */ }
console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
