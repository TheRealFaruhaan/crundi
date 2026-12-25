#!/usr/bin/env node
// The Windows check (redesign-8-gpu.md 8.6, card 32b245c3): CI's Windows
// build (the artifact crundi-v2-windows-x86_64, a folder) run in the owner's
// VM, driven from this PC. It works or it does not; nothing is timed.
//
//   gh run download <run> -n crundi-v2-windows-x86_64 -D <build>
//   tools/pc-win.sh dbus-run-session -- node tools/win-check.mjs <build> <out>
//                                         (a bus of its own: test/lib.mjs refuses the desktop's)
//   WIN_LOCAL=.bin/debug/crundi-v2 tools/pc-run.sh xvfb-run -a node tools/win-check.mjs - <out>
//                                         (the same steps here, with a Linux build: tries the script)
//
// Everything in the VM is in one folder, %USERPROFILE%\crundi-wincheck, gone
// at the end, with the two scheduled tasks that start things in the desktop
// session (sshd's own session has no desktop): nothing installed, no setting
// changed. The client gets its own config, AppData and CEF folders there and
// reaches a stub server on this PC (tools/stub-server.sh) and a page of ours
// through the ssh link (-R); its test driver comes back the same way (-L).
// pc-win.sh boots the VM before and shuts it down after.
//
// Out: <out>/report.md and report.json (each step: ok or not, what was seen),
// <out>/<step>.png (the window as drawn, by the driver), <out>/<step>-screen.png
// (the VM's whole screen, Windows' own frame around it), <out>/app.log.
import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, copyFileSync, readdirSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { totpNow } from '../../src/auth-password.js';
import { connect } from 'node:net';
import { sleep } from '../test/lib.mjs';

const [BUILD, OUT] = process.argv.slice(2);
const LOCAL = process.env.WIN_LOCAL || '';
if (!BUILD || !OUT || (!LOCAL && !existsSync(join(BUILD, 'crundi-v2.exe')))) { console.error('usage: tools/pc-win.sh dbus-run-session -- node tools/win-check.mjs <the build\'s folder, with crundi-v2.exe> <out>'); process.exit(2); }
const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, '..', '..');
// Ports of this round (4580-4589): the stub server, the driver, our page.
const SRV = Number(process.env.WIN_SERVER_PORT || 4586), DRV = Number(process.env.WIN_DRIVER_PORT || 4587), PAGE = Number(process.env.WIN_PAGE_PORT || 4589);
const SERVER = `http://127.0.0.1:${SRV}`;
mkdirSync(OUT, { recursive: true });
const NOTES = join(OUT, 'work');
mkdirSync(NOTES, { recursive: true });
const report = [];
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

// ─── The VM: ssh (key auth, our own known_hosts), one master with the tunnels ───
const SOCK = join(tmpdir(), `crundi-wincheck-${process.pid}.sock`);
const SSHO = ['-i', join(homedir(), '.ssh', 'id_ed25519'), '-o', 'BatchMode=yes', '-o', `UserKnownHostsFile=${join(NOTES, 'known_hosts')}`, '-o', 'StrictHostKeyChecking=accept-new', '-o', `ControlPath=${SOCK}`, '-o', 'ConnectTimeout=15'];
const VM = 'agent@127.0.0.1';
/** One PowerShell line in the VM (sshd's DefaultShell is PowerShell): its output. */
function ps(cmd, { ok = false } = {}) {
  try { return execFileSync('ssh', ['-p', '2222', ...SSHO, VM, cmd], { encoding: 'utf8', timeout: 120000, stdio: ['ignore', 'pipe', 'pipe'] }).replace(/\r/g, ''); }
  catch (e) { if (ok) return `(failed: ${String(e.stderr || e.message).trim().slice(0, 400)})`; throw e; }
}
const scp = (args) => execFileSync('scp', ['-P', '2222', ...SSHO, '-q', ...args], { timeout: 900000, stdio: ['ignore', 'pipe', 'pipe'] });
let master = null, HOME = '', DIR = '';
const win = (p) => `${DIR}\\${p}`;

// ─── The app: started in the VM's desktop session, or here (WIN_LOCAL) ───
let localApp = null, localExited = false;
const TASK = 'crundi-wincheck', EYE = 'crundi-wincheck-eye';
function writeVmFiles() {
  const env = [
    `set CRUNDI_TEST_PORT=${DRV}`, `set CRUNDI_CONFIG_DIR=${win('config')}`, `set CRUNDI_OPEN_URL_FILE=${win('config')}\\open-url.txt`,
    `set CRUNDI_CEF_CACHE=${win('cef')}`, `set APPDATA=${win('appdata')}`, `set LOCALAPPDATA=${win('localappdata')}`, 'set RUST_BACKTRACE=1',
  ];
  writeFileSync(join(NOTES, 'run.cmd'), ['@echo off', ...env, `cd /d ${win('app')}`, `crundi-v2.exe > ${win('app.log')} 2>&1`, `echo exit %ERRORLEVEL% >> ${win('app.log')}`, ''].join('\r\n'));
  // The eye: what a person's hands and eyes do, in the desktop session. "screen <file>" takes the
  // whole screen; "keys <file>" brings the client's window to the front and types the text in the
  // file as real key presses (SendKeys: Windows' own input queue, not the driver's).
  writeFileSync(join(NOTES, 'eye.ps1'), [
    'param($what, $arg)',
    'Add-Type -AssemblyName System.Windows.Forms, System.Drawing',
    `$d = '${DIR}'`,
    'try {',
    '  if ($what -eq "screen") {',
    '    $b = [System.Windows.Forms.SystemInformation]::VirtualScreen',
    '    $bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height',
    '    $g = [System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($b.Left, $b.Top, 0, 0, $bmp.Size)',
    '    $bmp.Save("$d\\out\\$arg", [System.Drawing.Imaging.ImageFormat]::Png); $g.Dispose(); $bmp.Dispose()',
    '  } elseif ($what -eq "windows") {',
    // (Round 14: every visible top-level window in the desktop session, with its process: which one the picture shows.)
    '    Add-Type -TypeDefinition @"',
    'using System; using System.Text; using System.Runtime.InteropServices; using System.Collections.Generic;',
    'public static class Wins {',
    '  public delegate bool P(IntPtr h, IntPtr l);',
    '  [DllImport("user32.dll")] static extern bool EnumWindows(P p, IntPtr l);',
    '  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);',
    '  [DllImport("user32.dll")] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);',
    '  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);',
    '  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint c);',
    '  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);',
    '  [StructLayout(LayoutKind.Sequential)] public struct R { public int L, T, Rt, B; }',
    '  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out R r);',
    '  public static List<string> All() { var r = new List<string>(); EnumWindows((h, l) => { if (IsWindowVisible(h) && GetWindow(h, 4) == IntPtr.Zero) { var s = new StringBuilder(256); GetWindowText(h, s, 256); uint p; GetWindowThreadProcessId(h, out p); R w; GetWindowRect(h, out w); r.Add(p + " " + h.ToInt64().ToString("x") + " ex=" + GetWindowLong(h, -20).ToString("x") + " " + w.L + "," + w.T + "," + w.Rt + "," + w.B + " \\"" + s + "\\""); } return true; }, IntPtr.Zero); return r; }',
    '}',
    '"@',
    '    $names = @{}; Get-Process | ForEach-Object { $names[[uint32]$_.Id] = $_.ProcessName }',
    '    [Wins]::All() | ForEach-Object { $id = [uint32]($_.Split(" ")[0]); "$($names[$id]) $_" } | Out-File -Encoding utf8 "$d\\out\\$arg"',
    '  } elseif ($what -eq "keys") {',
    '    $p = Get-Process crundi-v2 -ErrorAction Stop | Select-Object -First 1',
    '    $sh = New-Object -ComObject WScript.Shell; $front = $sh.AppActivate($p.Id); Start-Sleep -Milliseconds 400',
    '    $text = [IO.File]::ReadAllText("$d\\$arg")',
    '    [System.Windows.Forms.SendKeys]::SendWait($text)',
    '    "front=$front" | Out-File -Encoding ascii "$d\\eye-note.txt"',
    '  }',
    '  "done" | Out-File -Encoding ascii "$d\\eye-done.txt"',
    '} catch { "error: $_" | Out-File -Encoding ascii "$d\\eye-done.txt" }',
    '',
  ].join('\r\n'));
}
async function startApp() {
  if (LOCAL) {
    const cfg = join(NOTES, 'local-config');
    mkdirSync(cfg, { recursive: true });
    const env = { ...process.env, CRUNDI_TEST_PORT: String(DRV), CRUNDI_CONFIG_DIR: cfg, CRUNDI_OPEN_URL_FILE: join(cfg, 'open-url.txt'), CRUNDI_CEF_CACHE: join(cfg, 'cef'), XDG_SESSION_TYPE: 'x11' };
    delete env.WAYLAND_DISPLAY;
    localApp = spawn(LOCAL, [], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    const log = [];
    localApp.stdout.on('data', (d) => log.push(d)); localApp.stderr.on('data', (d) => log.push(d));
    localApp.on('exit', () => { localExited = true; writeFileSync(join(OUT, 'app.log'), Buffer.concat(log)); });
    return;
  }
  ps(`schtasks /create /tn ${TASK} /tr '${win('run.cmd')}' /sc once /st 23:59 /it /f`);
  ps(`schtasks /run /tn ${TASK}`);
}
/** The eye in the desktop session (a task of its own, run and waited for). */
async function eye(what, arg) {
  if (LOCAL) return what === 'keys' ? 'local: no real keys here' : 'local: no screen';
  ps(`Remove-Item -ErrorAction SilentlyContinue '${win('eye-done.txt')}','${win('eye-note.txt')}'; exit 0`);
  ps(`schtasks /create /tn ${EYE} /tr 'powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ${win('eye.ps1')} ${what} ${arg}' /sc once /st 23:59 /it /f`);
  ps(`schtasks /run /tn ${EYE}`);
  for (let i = 0; i < 40; i++) {
    await sleep(500);
    const r = ps(`if (Test-Path '${win('eye-done.txt')}') { Get-Content '${win('eye-done.txt')}' }`, { ok: true }).trim();
    if (r) { const n = ps(`if (Test-Path '${win('eye-note.txt')}') { Get-Content '${win('eye-note.txt')}' }; exit 0`, { ok: true }).trim(); return n ? `${r}, ${n}` : r; }
  }
  return 'the eye did not answer in 20 s';
}
const keysFile = (name, text) => { writeFileSync(join(NOTES, name), text); if (!LOCAL) scp([join(NOTES, name), `${VM}:crundi-wincheck/${name}`]); };

// ─── The PC's side: a stub server and a page ───
let serverPid = 0;
async function startServer() {
  const child = spawn(join(HERE, 'stub-server.sh'), [String(SRV)], { stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  const log = [];
  child.stdout.on('data', (d) => log.push(d)); child.stderr.on('data', (d) => log.push(d));
  for (let i = 0; i < 120; i++) {
    await sleep(500);
    try { const r = await fetch(`${SERVER}/api/auth/methods`); if (r.ok) break; } catch { /* not yet */ }
  }
  try { serverPid = Number(readFileSync(`/tmp/crundi-devtest-${SRV}/server.pid`, 'utf8').trim()); } catch { /* none */ }
  // An invented prompt in its terminals (the pictures name no machine of the owner's; the repository is public).
  writeFileSync(`/tmp/crundi-devtest-${SRV}-home/.bashrc`, "PS1='harbour$ '\n");
  child.unref();
  const http = async (method, path, body, tok) => {
    const r = await fetch(SERVER + path, { method, headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return r.json().catch(() => ({}));
  };
  const m = await http('GET', '/api/auth/methods');
  if (!m.setupRequired) throw new Error(`${SERVER} is not fresh: ${Buffer.concat(log).toString().slice(-800)}`);
  const password = 'win-check-' + Math.random().toString(36).slice(2, 10);
  const s = await http('POST', '/api/auth/setup', { method: 'password', password });
  const projDir = `/tmp/crundi-devtest-${SRV}/proj`;
  await http('POST', '/api/projects', { alias: 'demo', name: 'Demo', path: projDir, create: true }, s.token);
  await http('POST', '/api/voice/kid/pin', { pin: '2468' }, s.token);
  const data = join(dirname(projDir), 'data');
  const seeded = execFileSync(process.execPath, [join(ROOT, 'scripts/seed-widgets.mjs'), data, 'demo'], { env: { ...process.env, DATA_DIR: data, DOTENV_PATH: join(dirname(projDir), 'config/crundi/.env') }, encoding: 'utf8' }).trim();
  return { password, secret: s.totpSecret, token: s.token, seeded };
}
const page = createServer((req, res) => {
  res.setHeader('content-type', 'text/html');
  res.end('<!doctype html><title>A page from the PC</title><body style="margin:0;font:20px sans-serif;background:linear-gradient(135deg,#38bdf8,#6366f1 50%,#e879f9);color:#fff;height:100vh;display:grid;place-items:center">A page from the PC, in the drawer</body>');
});

// ─── The steps ───
let d = null;
// The driver through ssh -L: the local end accepts at once, even before the app
// listens in the VM (ssh then closes the channel), so a link counts only once a
// state question is answered. Every question has its time limit: a closed or
// silent link fails the call instead of hanging the check.
function driverLink(port) {
  return new Promise((resolve) => {
    const sock = connect(port, '127.0.0.1');
    let buf = '', done = false;
    const waiting = [];
    const fail = () => { if (done) return; done = true; for (const w of waiting.splice(0)) w(null); sock.destroy(); resolve(null); };
    sock.on('data', (c) => {
      buf += c;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); try { waiting.shift()?.(JSON.parse(line)); } catch { /* not json */ } }
    });
    sock.on('error', fail); sock.on('close', fail);
    const send = (cmd, ms = 60000) => new Promise((r, j) => {
      if (done) { j(new Error('the driver link is closed')); return; }
      const t = setTimeout(() => j(new Error(`no answer to ${cmd.cmd} in ${ms / 1000} s`)), ms);
      waiting.push((v) => { clearTimeout(t); v ? r(v) : j(new Error('the driver link closed')); });
      sock.write(JSON.stringify(cmd) + '\n');
    });
    sock.once('connect', () => {
      sock.setNoDelay(true);
      send({ cmd: 'state' }, 5000).then(() => resolve({ send, close: () => sock.end() }), fail);
    });
  });
}
async function driver(port, alive, ms = 90000) {
  const end = Date.now() + ms;
  while (Date.now() < end && alive()) { const l = await driverLink(port); if (l) return l; await sleep(1000); }
  throw new Error('no test driver');
}
const state = async () => (await d.send({ cmd: 'state' })).state || {};
const ui = (n, ...args) => d.send({ cmd: 'ui', name: n, args: args.map(String) });
const act = (n, ...args) => ui(`desktop:${n}`, ...args);
const D = (s) => s.areas?.desktop || {};
async function until(test, ms = 20000) {
  const end = Date.now() + ms;
  let last = null;
  while (Date.now() < end) { try { last = await state(); if (test(last)) return last; } catch { /* not yet */ } await sleep(250); }
  return null;
}
async function picture(name) {
  await sleep(500);
  if (!LOCAL) return `screen: ${await eye('screen', `${name}.png`)}`;
  const r = await d.send({ cmd: 'snapshot', path: join(OUT, `${name}.png`) });
  return r?.ok ? 'picture' : `no picture (${r?.error})`;
}
/** The desktop session's visible windows (the eye) and the Crundi-like processes of any session (ssh). */
async function screenWindows(file) {
  if (LOCAL) return 'local';
  const e = await eye('windows', file);
  const list = ps(`if (Test-Path '${win('out')}\\${file}') { (Get-Content '${win('out')}\\${file}') -join ' | ' }; exit 0`, { ok: true }).trim();
  const procs = ps('(Get-Process | Where-Object { $_.ProcessName -match \'crundi\' -or ($_.Path -and $_.Path -match \'crundi\') } | ForEach-Object { $_.ProcessName + \':\' + $_.Id + \':session \' + $_.SessionId + \':\' + $_.Path }) -join \' | \'; exit 0', { ok: true }).trim();
  return `windows (eye: ${e}) ${list || 'none'}; processes ${procs || 'none'}`;
}
async function step(name, f) {
  say('…', name);
  let ok = false, seen = '';
  try { [ok, seen] = await f(); } catch (e) { seen = `threw: ${e.stack || e}`; }
  report.push({ name, ok, seen });
  say(ok ? 'ok  ' : 'FAIL', name, '—', String(seen).slice(0, 300));
  return ok;
}

let vmProcs = '';
async function main() {
  say(`build ${BUILD}${LOCAL ? ` (local: ${LOCAL})` : ''}; server ${SRV}, driver ${DRV}, page ${PAGE}`);
  await new Promise((r) => page.listen(PAGE, '127.0.0.1', r));
  const srv = await startServer();
  say('stub server up, pid', serverPid);
  if (!LOCAL) {
    master = spawn('ssh', ['-p', '2222', ...SSHO, '-M', '-N', '-o', 'ExitOnForwardFailure=yes', '-R', `127.0.0.1:${SRV}:127.0.0.1:${SRV}`, '-R', `127.0.0.1:${PAGE}:127.0.0.1:${PAGE}`, '-L', `127.0.0.1:${DRV}:127.0.0.1:${DRV}`, VM], { stdio: ['ignore', 'ignore', 'pipe'] });
    for (let i = 0; i < 60 && !existsSync(SOCK); i++) await sleep(500);
    HOME = ps('$env:USERPROFILE').trim();
    DIR = `${HOME}\\crundi-wincheck`;
    report.push({ name: 'the VM', ok: true, seen: ps('(Get-CimInstance Win32_OperatingSystem).Caption + \' \' + (Get-CimInstance Win32_OperatingSystem).Version + \'; GPU: \' + ((Get-CimInstance Win32_VideoController).Name -join \', \') + \'; sessions: \' + ((query user 2>&1) -join \' | \')', { ok: true }).trim() });
    ps(`if (Test-Path '${DIR}') { Remove-Item -Recurse -Force '${DIR}' }; New-Item -ItemType Directory '${DIR}','${win('app')}','${win('out')}','${win('config')}','${win('appdata')}','${win('localappdata')}' | Out-Null`);
    writeVmFiles();
    say('copying the build');
    execFileSync('tar', ['-cf', join(NOTES, 'build.tar'), '-C', BUILD, '.']);
    scp([join(NOTES, 'build.tar'), join(NOTES, 'run.cmd'), join(NOTES, 'eye.ps1'), `${VM}:crundi-wincheck/`]);
    rmSync(join(NOTES, 'build.tar'), { force: true });
    ps(`tar -xf '${win('build.tar')}' -C '${win('app')}'; Remove-Item '${win('build.tar')}'`);
    say('copied:', ps(`(Get-ChildItem -Recurse '${win('app')}' | Measure-Object -Sum Length).Sum`).trim(), 'bytes');
  }
  await startApp();
  try { d = await driver(DRV, () => !localExited); } catch (e) { report.push({ name: 'the app starts with its driver', ok: false, seen: String(e) }); return; }
  const url = SERVER;

  await step('the app starts and shows the sign-in page', async () => {
    const s = await until((s) => !s.signedIn && s.signinStep, 30000);
    return [!!s, `${s ? `step ${s.signinStep}` : 'no sign-in state'}; ${await picture('1-sign-in')}; ${await screenWindows('windows-start.txt')}`];
  });
  await step('it signs in to the stub server', async () => {
    await ui('check-server', url);
    const a = await until((s) => s.signinStep === 'Login', 20000);
    if (!a) return [false, 'the server step never reached Login'];
    await picture('2-login');
    await ui('sign-in-password', url, srv.password, totpNow(srv.secret));
    const s = await until((s) => s.signedIn && s.project === 'demo' && s.online, 40000);
    await ui('usage-clock', 'off');
    return [!!s, `${s ? 'signed in, the project open, online' : 'not signed in'}; ${await picture('3-signed-in')}`];
  });
  await step('the top bar: its window buttons and the tabs', async () => {
    const f = {};
    for (const w of ['Minimize', 'Maximize', 'Close']) { const r = await ui('find', w); f[w] = r?.ok ? `${Math.round(r.x)},${Math.round(r.y)}` : 'not found'; }
    const s = await state();
    for (const w of ['Workbench', 'Git', 'Files']) { const r = await ui('find', w); f[w] = r?.ok ? `${Math.round(r.x)},${Math.round(r.y)}` : 'not found'; }
    return [Object.values(f).every((v) => v !== 'not found'), `${JSON.stringify(f)}; tab ${JSON.stringify(s.tab)}; ${await picture('4-top-bar')}`];
  });
  await step('a chat with text, typed with real keys', async () => {
    await ui('new-chat');
    let s = await until((s) => s.composer?.state === 'idle', 30000);
    if (!s) return [false, 'no chat composer'];
    await ui('composer-focus');
    keysFile('chat-keys.txt', 'Hello from Windows{ENTER}');
    const e = await eye('keys', 'chat-keys.txt');
    s = await until((s) => s.log?.rows?.some((r) => r.kind === 'assistant') && s.chatState === 'idle', 30000);
    let how = 'real keys';
    if (!s) {
      how = 'the driver (the real keys did not reach it)';
      await ui('composer-text', 'Hello from Windows'); await ui('composer-send');
      s = await until((s) => s.log?.rows?.some((r) => r.kind === 'assistant') && s.chatState === 'idle', 30000);
    }
    const rows = (s || await state()).log?.rows?.map((r) => r.kind) || [];
    return [!!s && how === 'real keys', `sent by ${how} (eye: ${e}); rows ${JSON.stringify(rows)}; ${await picture('5-chat')}`];
  });
  await step('a terminal, typed with real keys', async () => {
    await ui('tab', 'workbench');
    await ui('add-pane', 'terminal');
    await until((s) => s.panes?.some((k) => k.startsWith('pend:')), 10000);
    await ui('workspace:launch', '', 'shell');
    let s = await until((s) => s.panes?.some((k) => k.startsWith('term:')), 30000);
    if (!s) return [false, 'no terminal pane'];
    const key = s.panes.find((k) => k.startsWith('term:'));
    const TS = (s) => s.workspace?.terms?.find((x) => x.key === key);
    s = await until((s) => TS(s)?.screen?.some((l) => /\$\s*$/.test(l) || /\$ /.test(l)), 20000);
    if (!s) return [false, 'no prompt in the terminal'];
    await ui('workspace:term-focus', key);
    keysFile('term-keys.txt', 'echo typed-on-windows{ENTER}');
    const e = await eye('keys', 'term-keys.txt');
    s = await until((s) => TS(s)?.screen?.some((l) => l.trim() === 'typed-on-windows'), 15000);
    let how = 'real keys';
    if (!s) {
      how = 'the driver (the real keys did not reach it)';
      for (const ch of 'echo typed-by-driver') await ui('workspace:term-key', key, ch, '');
      await ui('workspace:term-key', key, '\n', '');
      s = await until((s) => TS(s)?.screen?.some((l) => l.trim() === 'typed-by-driver'), 15000);
    }
    return [!!s && how === 'real keys', `${s ? `the shell ran the line typed by ${how}` : 'the line never ran'} (eye: ${e}); ${await picture('6-terminal')}`];
  });
  await step('Cru opens and closes', async () => {
    await act('cru');
    const a = await until((s) => D(s).cru?.open && D(s).cru?.ui?.w > 0, 10000);
    const pa = await picture('7-cru-open');
    await act('cru');
    const b = await until((s) => !D(s).cru?.open, 10000);
    return [!!a && !!b, `${a ? 'opened' : 'never opened'}, ${b ? 'closed' : 'never closed'}; ${pa}`];
  });
  await step('a page in the browser drawer, with the frames\' mode and reason', async () => {
    await act('browser');
    let s = await until((s) => D(s).drawer?.open && D(s).drawer?.tabs?.length >= 1, 15000);
    if (!s) return [false, 'the drawer did not open'];
    await act('go', `http://127.0.0.1:${PAGE}/`);
    // (Round 14: each hop of the host's messages to the tab, sampled every 5 s while it waits,
    // so one start tells where they stop: webview hops.rs, the host's Stats.)
    const tabOf = (x) => (D(x).drawer?.tabs || []).map((t) => ({ title: t.title, panel: t.panel, view: t.view, frames: t.frames, drawn: t.drawn, loading: t.loading, paused: t.paused }));
    const hops = (x) => {
      const h = D(x).browserHost || {}, l = h.link || {}, hs = h.host || {};
      return { pumps: D(x).pumps, why: (D(x).pumpWhy || []).slice(-3), host: { events: hs.events, written: hs.written, writeMs: hs.writeMs, sent: hs.sent, hidden: hs.hidden, gpu: hs.gpu }, read: l.read, queued: l.queued, wakes: l.wakes, wakesEarly: l.wakesEarly, waker: l.waker, task: l.task, linkPumps: l.pumps, taken: l.taken, dropped: l.dropped, views: l.views, nowMs: l.nowMs };
    };
    const timeline = [];
    const t0 = Date.now();
    let lastSample = 0;
    s = await until((x) => {
      if (Date.now() - lastSample >= 5000 && timeline.length < 20) { lastSample = Date.now(); const t = tabOf(x)[0] || {}; timeline.push({ s: Math.round((Date.now() - t0) / 1000), title: t.title, loading: t.loading, frames: t.frames, drawn: t.drawn, hops: hops(x) }); }
      return D(x).drawer?.tabs?.some((t) => /A page from the PC/.test(t.title) && t.frames > 0);
    }, 90000);
    await sleep(1500);
    const now = await state();
    const h = D(now).browserHost || {};
    const g = h.gpu || {};
    // (The tab as the driver sees it: its panel's count of frames, and its page texture's, either path.)
    const tabs = tabOf(now);
    const pic = await picture('8-drawer');
    // Read again after the picture (round 13: the picture showed the title the state just before did not).
    const after = await state().catch(() => null);
    // Every window on the screen and every Crundi-like process (round 13's taskbar had two Crundi buttons).
    const windows = await screenWindows('windows-drawer.txt');
    return [!!s, `${s ? 'the page is drawn' : 'no frame of the page'}; tabs ${JSON.stringify(tabs)}; after the picture ${JSON.stringify(after && tabOf(after))}; hops now ${JSON.stringify(hops(now))}; after the picture ${JSON.stringify(after && hops(after))}; timeline ${JSON.stringify(timeline)}; windows ${windows}; app side ${JSON.stringify(g.app || {})}; mode ${JSON.stringify(g.mode)}, why ${JSON.stringify(g.why)}, hello ${JSON.stringify(g.hello)}, wanted ${JSON.stringify(g.wanted)}, asked ${JSON.stringify(g.asked)}; host ${JSON.stringify({ state: h.state, starts: h.starts, crashes: h.crashes, error: h.error })}; ${pic}`];
  });
  await step('a widget', async () => {
    // (task-progress: the example in the dock, on screen without asking.)
    await act('drawer', 'false');
    const s = await until((s) => (s.areas?.nativeWidgets || []).some((w) => w.id === 'task-progress' && w.state === 'Ready' && w.loaded), 20000);
    const all = (s || await state()).areas?.nativeWidgets || [], w = all.find((w) => w.id === 'task-progress');
    return [!!s, `${w ? JSON.stringify({ state: w.state, loaded: w.loaded, onScreen: w.onScreen }) : `not among ${JSON.stringify(all.map((w) => [w.id, w.state]))} (seeded: ${srv.seeded.slice(0, 200)})`}; ${await picture('9-widget')}`];
  });
  await step('the PIN lock on and off', async () => {
    await act('tray-pick', 'lock-full');
    const a = await until((s) => D(s).lock?.on && D(s).lock?.mode === 'full', 15000);
    if (!a) return [false, 'the lock did not come on'];
    const pa = await picture('10-lock-on');
    keysFile('pin-keys.txt', '2468{ENTER}');
    const e = await eye('keys', 'pin-keys.txt');
    let b = await until((s) => !D(s).lock?.on, 10000), how = 'real keys';
    if (!b) { how = 'the keypad (the real keys did not unlock it)'; for (const k of ['2', '4', '6', '8', 'OK']) await act('lock-key', k); b = await until((s) => !D(s).lock?.on, 10000); }
    return [!!b && how === 'real keys', `on; ${b ? `off by ${how}` : 'never off'} (eye: ${e}); ${pa}; ${await picture('11-lock-off')}`];
  });
  await step('quitting ends every process, the browser host too', async () => {
    const before = LOCAL ? execFileSync('pgrep', ['-a', '-f', 'crundi-'], { encoding: 'utf8' }).split('\n').filter((l) => l.includes(dirname(LOCAL))).length
      : ps('(Get-Process crundi-v2,crundi-browser-host -ErrorAction SilentlyContinue | ForEach-Object { $_.ProcessName + \':\' + $_.Id }) -join \' \'; exit 0').trim();
    await act('tray-pick', 'quit').catch(() => {});
    let after = '';
    for (let i = 0; i < 30; i++) {
      await sleep(1000);
      after = LOCAL ? (localExited ? '' : 'the client') : ps('(Get-Process crundi-v2,crundi-browser-host -ErrorAction SilentlyContinue | ForEach-Object { $_.ProcessName + \':\' + $_.Id }) -join \' \'; exit 0').trim();
      if (!after) break;
    }
    const s = await eye('screen', '12-after-quit-screen.png');
    return [!after, `before: ${before || 'none'}; 30 s after Quit: ${after || 'none left'}; screen: ${s}`];
  });
}

async function cleanup() {
  try { d?.close(); } catch { /* gone */ }
  if (LOCAL) { try { localApp?.kill(); } catch { /* gone */ } }
  else if (DIR) {
    try {
      // What was left running (a failed quit) is stopped by its id, then the log and the pictures come back.
      ps('Get-Process crundi-v2,crundi-browser-host -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.Id -Force }', { ok: true });
      await sleep(1500);
      scp(['-r', `${VM}:crundi-wincheck/out/.`, OUT]);
    } catch (e) { say('pictures not fetched:', String(e.message).slice(0, 200)); }
    try { scp([`${VM}:crundi-wincheck/app.log`, join(OUT, 'app.log')]); } catch { /* none */ }
    for (const t of [TASK, EYE]) ps(`schtasks /delete /tn ${t} /f`, { ok: true });
    ps(`Remove-Item -Recurse -Force '${DIR}'`, { ok: true });
    report.push({ name: 'the VM left as it was', ok: true, seen: `folder gone: ${ps(`Test-Path '${DIR}'`, { ok: true }).trim() === 'False'}; tasks: ${Number(ps(`@(Get-ScheduledTask -TaskName ${TASK},${EYE} -ErrorAction SilentlyContinue).Count`, { ok: true }).trim()) ? 'still there' : 'gone'}` });
  }
  if (master) { try { execFileSync('ssh', ['-p', '2222', ...SSHO, '-O', 'exit', VM], { stdio: 'ignore' }); } catch { /* gone */ } try { master.kill(); } catch { /* gone */ } }
  if (serverPid) { try { process.kill(serverPid); } catch { /* gone */ } }
  page.close();
  await sleep(1000);
  for (const f of [`/tmp/crundi-devtest-${SRV}`, `/tmp/crundi-devtest-${SRV}-home`]) rmSync(f, { recursive: true, force: true });
  rmSync(NOTES, { recursive: true, force: true });
  const md = ['# The Windows check', '', `Build: ${LOCAL || BUILD}`, '', ...report.map((r) => `- **${r.ok ? 'works' : 'FAILS'}**: ${r.name}. ${r.seen}`), ''].join('\n');
  writeFileSync(join(OUT, 'report.md'), md);
  writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 2));
  console.log('\n' + md);
}

const stop = setTimeout(() => { say('the check took over 20 minutes: stopped'); cleanup().finally(() => process.exit(3)); }, 20 * 60000);
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => cleanup().finally(() => process.exit(130)));
try { await main(); } catch (e) { report.push({ name: 'the check itself', ok: false, seen: String(e.stack || e).slice(0, 1500) }); }
clearTimeout(stop);
await cleanup();
process.exit(report.every((r) => r.ok) ? 0 : 1);
