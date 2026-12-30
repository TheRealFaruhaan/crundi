// In the VM, from the tree's root: a standalone server in a folder of its own (its own DATA_DIR, HOME and port),
// an on: "server" browser through /api/mcp/call, and the count of Chrome processes while it runs, after
// browser_close and its idle stop, and after the server itself is ended (taskkill /F: a service stop or crash).
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const home = join(process.argv[2] || (process.platform === 'win32' ? 'C:\\Users\\agent\\crundi-w20\\srv' : '/tmp/apps-w20-srv/srv'));
const port = 4821;
rmSync(home, { recursive: true, force: true });
for (const d of ['projects/p1', 'tmp', 'data']) mkdirSync(join(home, d), { recursive: true });
writeFileSync(join(home, 'own.env'), '');
// The installed server offers nothing until a sign-in method exists (as test-dev-children.mjs does it).
{
  const { hashPassword, generateTotpSecret } = await import(new URL('file:///' + join(root, 'src', 'auth-password.js').replace(/\\/g, '/')).href);
  writeFileSync(join(home, 'data', 'auth.json'), JSON.stringify({ password: { hash: hashPassword('test-password-1234'), totpSecret: generateTotpSecret(), enabled: true } }));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const win = process.platform === 'win32';
const chromes = () => {
  if (!win) return readdirSync('/proc').filter((n) => /^\d+$/.test(n)).map((pid) => { try { return pid + '\t' + readFileSync(`/proc/${pid}/cmdline`, 'utf8').replace(/\0/g, ' '); } catch { return ''; } }).filter((l) => l.includes(join(home, 'tmp')) && !l.includes('index.js'));
  const r = spawnSync('powershell', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process -Filter \"Name like 'chrome%'\" | ForEach-Object { \"$($_.ProcessId)`t$($_.CommandLine)\" }"], { encoding: 'utf8' });
  return String(r.stdout || '').split(/\r?\n/).filter((l) => l.includes(join(home, 'tmp')));
};
const e = { ...process.env };
for (const k of Object.keys(e)) if (/^(CRUNDI_|TELEGRAM_|DATA_DIR|PROJECTS_DIR|DOTENV_PATH|WEB_PORT|DEV_WEB_PORT)/.test(k)) delete e[k];
Object.assign(e, {
  HOME: home, USERPROFILE: home, APPDATA: join(home, 'AppData', 'Roaming'), LOCALAPPDATA: join(home, 'AppData', 'Local'),
  TMPDIR: join(home, 'tmp'), TEMP: join(home, 'tmp'), TMP: join(home, 'tmp'),
  DATA_DIR: join(home, 'data'), PROJECTS_DIR: join(home, 'projects'), DOTENV_PATH: join(home, 'own.env'),
  HOMEPOOL_DISABLE: '1', DISABLE_TUNNEL: '1', DEV_WEB_PORT: String(port), CRUNDI_CHROME_IDLE_MS: '3000',
  CRUNDI_CHROME: process.env.W20_CHROME,
});
const t0 = Date.now();
const child = spawn(process.execPath, [join(root, 'src', 'index.js'), '--dev'], { cwd: root, env: e, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
child.stdout.on('data', (d) => { log += d; });
child.stderr.on('data', (d) => { log += d; });
const say = (s) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)} s] ${s}`);
try {
  for (let i = 0; i < 240 && !/\[crundi\] Ready!/.test(log) && child.exitCode === null; i++) await sleep(250);
  say(/Ready!/.test(log) ? `server up on ${port}, pid ${child.pid}` : `server NOT up: ${log.slice(-1500)}`);
  const key = readFileSync(join(home, 'data', '.api-key'), 'utf8').trim();
  const mcp = async (tool, args) => {
    const r = await fetch(`http://127.0.0.1:${port}/api/mcp/call`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Api-Key': key }, body: JSON.stringify({ tool, args }) });
    return r.json().catch(() => ({}));
  };
  let t = Date.now();
  const open = await mcp('browser_open', { alias: 'p1', name: 'w20', on: 'server', url: `http://127.0.0.1:${port}/` });
  say(`browser_open on: server -> ${JSON.stringify(open).slice(0, 300)} (${Date.now() - t} ms)`);
  const key1 = open.key || 'p1:default';
  const ev = await mcp('browser_eval', { alias: 'p1', key: key1, name: key1, code: 'document.title + " | " + location.href' });
  say(`browser_eval -> ${JSON.stringify(ev).slice(0, 300)}`);
  const shot = await mcp('browser_screenshot', { alias: 'p1', key: key1, name: key1 });
  say(`browser_screenshot -> ${shot && shot.ok !== false && !shot.error ? 'ok, ' + JSON.stringify(shot).length + ' bytes of answer' : JSON.stringify(shot).slice(0, 300)}`);
  say(`Chrome processes of this server while it runs: ${chromes().length}`);
  const cl = await mcp('browser_close', { alias: 'p1', key: key1, name: key1 });
  say(`browser_close -> ${JSON.stringify(cl).slice(0, 200)}`);
  await sleep(8000);
  say(`after browser_close and the idle stop (3 s): ${chromes().length} Chrome processes`);
  const again = await mcp('browser_open', { alias: 'p1', name: 'w20b', on: 'server', url: 'about:blank' });
  say(`browser_open again -> ${JSON.stringify(again).slice(0, 200)}; ${chromes().length} Chrome processes`);
  if (win) spawnSync('taskkill', ['/F', '/PID', String(child.pid)]); else child.kill('SIGKILL');
  await sleep(6000);
  const left = chromes();
  say(`after the server was ended (taskkill /F): ${left.length} Chrome processes left${left.length ? ':\n  ' + left.join('\n  ').slice(0, 1500) : ''}`);
  for (const l of left) { if (win) spawnSync('taskkill', ['/F', '/PID', l.split('\t')[0]]); else try { process.kill(Number(l.split('\t')[0]), 'SIGKILL'); } catch { /* gone */ } }
  const prof = existsSync(join(home, 'tmp')) ? readdirSync(join(home, 'tmp')).filter((n) => n.startsWith('crundi-chrome-')) : [];
  say(`profile folders left in its temp folder: ${prof.length} (the sweep takes them at the next start)`);
} catch (err) {
  say(`FAILED: ${err.stack || err}\n${log.slice(-2000)}`);
} finally {
  if (child.exitCode === null) { if (win) spawnSync('taskkill', ['/F', '/T', '/PID', String(child.pid)]); else child.kill('SIGKILL'); }
  writeFileSync(join(home, '..', 'server-log.txt'), log);
}
process.exit(0);
