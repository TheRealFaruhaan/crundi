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
  // Round 15: the windows by handle (wins.cs, loaded only by the modes that need it): "windows <file>"
  // lists every visible top-level window with its process; "shot <file> <hwnd>" pictures one window by
  // its handle (PrintWindow: its own content, whatever covers it); "click <x> <y>" and "drag <x1> <y1>
  // <x2> <y2>" are real mouse input (Windows' own queue), screen pixels; "type <file>" types into
  // whatever has the keys.
  writeFileSync(join(NOTES, 'wins.cs'), [
    'using System; using System.Text; using System.Threading; using System.Drawing; using System.Drawing.Imaging;',
    'using System.Runtime.InteropServices; using System.Collections.Generic;',
    'public static class Wins {',
    '  public delegate bool P(IntPtr h, IntPtr l);',
    '  [DllImport("user32.dll")] static extern bool EnumWindows(P p, IntPtr l);',
    '  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);',
    '  [DllImport("user32.dll")] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);',
    '  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);',
    '  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint c);',
    '  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);',
    '  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();',
    '  [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr h, IntPtr dc, uint f);',
    '  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);',
    '  [DllImport("user32.dll")] static extern void mouse_event(uint f, int dx, int dy, uint d, UIntPtr e);',
    '  [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);',
    '  [StructLayout(LayoutKind.Sequential)] public struct R { public int L, T, Rt, B; }',
    '  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out R r);',
    '  public static List<string> All() {',
    '    var r = new List<string>(); IntPtr fg = GetForegroundWindow(); string q = ((char)34).ToString();',
    '    EnumWindows((h, l) => {',
    '      if (IsWindowVisible(h) && GetWindow(h, 4) == IntPtr.Zero) {',
    '        var s = new StringBuilder(256); GetWindowText(h, s, 256); uint p; GetWindowThreadProcessId(h, out p); R w; GetWindowRect(h, out w);',
    '        r.Add(p + " " + h.ToInt64().ToString("x") + " ex=" + GetWindowLong(h, -20).ToString("x") + " " + w.L + "," + w.T + "," + w.Rt + "," + w.B + (h == fg ? " front " : " - ") + q + s.ToString() + q);',
    '      }',
    '      return true;',
    '    }, IntPtr.Zero);',
    '    return r;',
    '  }',
    '  public static string Shot(long hv, string path) {',
    '    IntPtr h = new IntPtr(hv); R w;',
    '    if (!GetWindowRect(h, out w)) return "no such window";',
    '    int wd = w.Rt - w.L, ht = w.B - w.T;',
    '    if (wd <= 0 || ht <= 0) return "an empty window";',
    '    bool ok;',
    '    using (Bitmap bmp = new Bitmap(wd, ht)) {',
    '      using (Graphics g = Graphics.FromImage(bmp)) { IntPtr dc = g.GetHdc(); ok = PrintWindow(h, dc, 2); g.ReleaseHdc(dc); }',
    '      if (ok) bmp.Save(path, ImageFormat.Png);',
    '    }',
    '    return ok ? "ok " + wd + "x" + ht : "PrintWindow failed";',
    '  }',
    '  static void To(int x, int y) {',
    '    SetCursorPos(x, y);',
    '    int sw = Math.Max(2, GetSystemMetrics(0)), sh = Math.Max(2, GetSystemMetrics(1));',
    '    mouse_event(0x8001, (x * 65535) / (sw - 1), (y * 65535) / (sh - 1), 0, UIntPtr.Zero);',
    '  }',
    '  public static void Click(int x, int y) { To(x, y); Thread.Sleep(150); mouse_event(2, 0, 0, 0, UIntPtr.Zero); Thread.Sleep(80); mouse_event(4, 0, 0, 0, UIntPtr.Zero); }',
    '  public static void Drag(int x1, int y1, int x2, int y2) {',
    '    To(x1, y1); Thread.Sleep(200); mouse_event(2, 0, 0, 0, UIntPtr.Zero); Thread.Sleep(250);',
    '    for (int i = 1; i <= 25; i++) { To(x1 + (x2 - x1) * i / 25, y1 + (y2 - y1) * i / 25); Thread.Sleep(30); }',
    '    Thread.Sleep(300); mouse_event(4, 0, 0, 0, UIntPtr.Zero);',
    '  }',
    '}',
    '',
  ].join('\r\n'));
  writeFileSync(join(NOTES, 'eye.ps1'), [
    'param($what, $arg, $arg2, $arg3, $arg4)',
    'Add-Type -AssemblyName System.Windows.Forms, System.Drawing',
    `$d = '${DIR}'`,
    'try {',
    '  if ($what -eq "screen") {',
    '    $b = [System.Windows.Forms.SystemInformation]::VirtualScreen',
    '    $bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height',
    '    $g = [System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($b.Left, $b.Top, 0, 0, $bmp.Size)',
    '    $bmp.Save("$d\\out\\$arg", [System.Drawing.Imaging.ImageFormat]::Png); $g.Dispose(); $bmp.Dispose()',
    '  } elseif ($what -in "windows","shot","click","drag") {',
    '    Add-Type -Path "$d\\wins.cs" -ReferencedAssemblies System.Drawing',
    '    if ($what -eq "windows") {',
    '      $info = @{}; Get-Process | ForEach-Object { $info[[uint32]$_.Id] = "$($_.ProcessName)|$($_.Path)" }',
    '      [Wins]::All() | ForEach-Object { $id = [uint32]($_.Split(" ")[0]); "$_ <$($info[$id])>" } | Out-File -Encoding utf8 "$d\\out\\$arg"',
    '    } elseif ($what -eq "shot") { [Wins]::Shot([Convert]::ToInt64($arg2, 16), "$d\\out\\$arg") | Out-File -Encoding ascii "$d\\eye-note.txt"',
    '    } elseif ($what -eq "click") { [Wins]::Click([int]$arg, [int]$arg2)',
    '    } else { [Wins]::Drag([int]$arg, [int]$arg2, [int]$arg3, [int]$arg4) }',
    '  } elseif ($what -eq "type") {',
    '    [System.Windows.Forms.SendKeys]::SendWait([IO.File]::ReadAllText("$d\\$arg"))',
    '  } elseif ($what -eq "keys") {',
    // (Our own client by its path, never another Crundi there.)
    '    $p = Get-Process crundi-v2 -ErrorAction Stop | Where-Object { $_.Path -like "$d\\app\\*" } | Select-Object -First 1',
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
// ─── Our own windows (round 15): by process id and path, never another Crundi there ───
let OUR_PID = 0;
/** Our client's process id: crundi-v2 started from our folder (any other Crundi in the VM is the owner's: only told apart). */
function ourPid() {
  if (LOCAL || OUR_PID) return OUR_PID;
  const r = ps(`(Get-Process crundi-v2 -ErrorAction SilentlyContinue | Where-Object { $_.Path -like '${win('app')}\\*' } | Select-Object -First 1).Id; exit 0`, { ok: true }).trim();
  OUR_PID = Number(r) || 0;
  return OUR_PID;
}
/** Every visible top-level window of the desktop session (the eye): pid, handle, rect, in front, title, process; ours marked. */
async function vmWindows(file) {
  if (LOCAL) return { list: [], eye: 'local' };
  const e = await eye('windows', file);
  const raw = ps(`if (Test-Path '${win('out')}\\${file}') { Get-Content -Encoding utf8 '${win('out')}\\${file}' }; exit 0`, { ok: true });
  const pid = ourPid();
  const list = raw.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
    const m = l.match(/^(\d+) ([0-9a-f]+) ex=(\S+) (-?\d+),(-?\d+),(-?\d+),(-?\d+) (front|-) "(.*)" <([^|]*)\|(.*)>$/);
    if (!m) return { raw: l };
    const [, p, hwnd, ex, l0, t0, r0, b0, front, title, name, path] = m;
    return { pid: Number(p), hwnd, ex, l: +l0, t: +t0, r: +r0, b: +b0, front: front === 'front', title, name, path, ours: Number(p) === pid };
  });
  return { list, eye: e };
}
const rectOf = (w) => `${w.l},${w.t} ${w.r - w.l}x${w.b - w.t}`;
/** The windows in words: ours, and every other Crundi-like one (the owner's, left alone). */
function windowsWords({ list, eye: e }) {
  const ours = list.filter((w) => w.ours).map((w) => `${w.hwnd} "${w.title}" ${rectOf(w)}${w.front ? ' in front' : ''}`);
  const crundi = list.filter((w) => !w.ours && /crundi/i.test(`${w.name} ${w.path} ${w.title}`)).map((w) => `pid ${w.pid} ${w.name} ${w.path || '(path not readable)'} ${w.hwnd} "${w.title}" ${rectOf(w)}${w.front ? ' in front' : ''}`);
  const front = list.find((w) => w.front);
  return `our pid ${OUR_PID}: ${ours.join('; ') || 'no window'}; other Crundi windows: ${crundi.join('; ') || 'none'}; in front: ${front ? `${front.ours ? 'ours' : `pid ${front.pid} ${front.name}`} "${front.title}"` : 'none'} (eye: ${e})`;
}
/** Our main window (the largest of ours) or the one whose title matches. */
const ourWindow = (list, title) => list.filter((w) => w.ours && (!title || title.test(w.title))).sort((a, b) => (b.r - b.l) * (b.b - b.t) - (a.r - a.l) * (a.b - a.t))[0];
/** One window by its handle (PrintWindow), and the whole screen beside it for the context. */
async function shotOf(w, name) {
  if (!w) return `no window of ours for ${name}`;
  const e = await eye('shot', `${name}.png ${w.hwnd}`);
  const note = ps(`if (Test-Path '${win('eye-note.txt')}') { Get-Content '${win('eye-note.txt')}' }; exit 0`, { ok: true }).trim();
  return `${name}: ${note || e} (window ${w.hwnd})`;
}
async function picture(name) {
  await sleep(500);
  if (LOCAL) { const r = await d.send({ cmd: 'snapshot', path: join(OUT, `${name}.png`) }); return r?.ok ? 'picture' : `no picture (${r?.error})`; }
  // Our own main window by its handle, then the whole screen as it looked (<name>-screen.png).
  const ws = await vmWindows(`windows-${name}.txt`);
  const own = await shotOf(ourWindow(ws.list), name);
  const screen = await eye('screen', `${name}-screen.png`);
  return `${own}; screen: ${screen}`;
}
/** Real mouse input in the desktop session, in screen pixels. */
// (Never below 0: a leading "-" on powershell -File's line reads as a parameter's name.)
const px = (v) => Math.max(0, Math.round(v));
const click = (x, y) => eye('click', `${px(x)} ${px(y)}`);
const drag = (x1, y1, x2, y2) => eye('drag', `${px(x1)} ${px(y1)} ${px(x2)} ${px(y2)}`);
/** The desktop session's windows and the Crundi-like processes of any session (ssh). */
async function screenWindows(file) {
  if (LOCAL) return 'local';
  const ws = await vmWindows(file);
  const procs = ps('(Get-Process | Where-Object { $_.ProcessName -match \'crundi\' -or ($_.Path -and $_.Path -match \'crundi\') } | ForEach-Object { $_.ProcessName + \':\' + $_.Id + \':session \' + $_.SessionId + \':\' + $_.Path }) -join \' | \'; exit 0', { ok: true }).trim();
  return `windows: ${windowsWords(ws)}; processes ${procs || 'none'}`;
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
    scp([join(NOTES, 'build.tar'), join(NOTES, 'run.cmd'), join(NOTES, 'eye.ps1'), join(NOTES, 'wins.cs'), `${VM}:crundi-wincheck/`]);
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
    const sample = (x) => { if (Date.now() - lastSample >= 5000 && timeline.length < 40) { lastSample = Date.now(); const t = tabOf(x)[0] || {}; timeline.push({ s: Math.round((Date.now() - t0) / 1000), host: D(x).browserHost?.state, title: t.title, loading: t.loading, frames: t.frames, drawn: t.drawn, hops: hops(x) }); } };
    // (Round 15: the browser host's start is timed apart from the page's load. In the VM its
    // first start took about 75 s (WARP, a build just copied there), so the 90 s for the page
    // ran out while the page was still coming, and every hop had carried what came.)
    const hostUp = await until((x) => { sample(x); return D(x).browserHost?.state === 'up'; }, 240000);
    const upS = Math.round((Date.now() - t0) / 1000);
    const t1 = Date.now();
    s = hostUp && await until((x) => {
      sample(x);
      return D(x).drawer?.tabs?.some((t) => /A page from the PC/.test(t.title) && t.frames > 0 && t.drawn > 0 && !t.loading);
    }, 90000);
    const pageS = Math.round((Date.now() - t1) / 1000);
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
    return [!!s, `${s ? 'the page is drawn' : 'no frame of the page'}; the browser host ${hostUp ? `up after ${upS} s` : 'not up in 240 s'}${hostUp ? `, the page ${s ? 'drawn' : 'not drawn'} ${pageS} s after that` : ''}; tabs ${JSON.stringify(tabs)}; after the picture ${JSON.stringify(after && tabOf(after))}; hops now ${JSON.stringify(hops(now))}; after the picture ${JSON.stringify(after && hops(after))}; timeline ${JSON.stringify(timeline)}; windows ${windows}; app side ${JSON.stringify(g.app || {})}; mode ${JSON.stringify(g.mode)}, why ${JSON.stringify(g.why)}, hello ${JSON.stringify(g.hello)}, wanted ${JSON.stringify(g.wanted)}, asked ${JSON.stringify(g.asked)}; host ${JSON.stringify({ state: h.state, starts: h.starts, crashes: h.crashes, error: h.error })}; ${pic}`];
  });
  await step('a widget', async () => {
    // (task-progress: the example in the dock, on screen without asking.)
    await act('drawer', 'false');
    const s = await until((s) => (s.areas?.nativeWidgets || []).some((w) => w.id === 'task-progress' && w.state === 'Ready' && w.loaded), 20000);
    const all = (s || await state()).areas?.nativeWidgets || [], w = all.find((w) => w.id === 'task-progress');
    return [!!s, `${w ? JSON.stringify({ state: w.state, loaded: w.loaded, onScreen: w.onScreen }) : `not among ${JSON.stringify(all.map((w) => [w.id, w.state]))} (seeded: ${srv.seeded.slice(0, 200)})`}; ${await picture('9-widget')}`];
  });
  await step('a panel in its own window (redesign-8-windows.md 4.2)', async () => {
    // A chat pane out by its "…" row, pictured by its own handle, a real press and typing in it,
    // moved by its header, back by ×; out by a drag and back by its icon; the lock with one out;
    // its draws while idle. Each real press (the eye, Windows' own input) is checked by the driver;
    // where one did not act, the driver's way is used and said.
    const seen = [];
    let ok = true;
    const no = (why) => { ok = false; seen.push(`FAILS: ${why}`); };
    const PW = (x) => x.panelWindows || { open: [], hidden: [] };
    await ui('tab', 'workbench');
    let s = await state();
    const key = (s.panes || []).find((k) => k.startsWith('live:'));
    if (!key) return [false, `no chat pane to take out (panes ${JSON.stringify(s.panes)})`];
    const out = (x) => PW(x).open.find((w) => w.key === key);
    const wname = `demo/${key}`;
    const inWin = (cmd) => d.send({ ...cmd, window: wname });
    const drv = async () => ((await state()).windows || []).find((w) => w.id === wname);
    const ourPanel = async (file) => ourWindow((await vmWindows(file)).list, /, Demo$/);
    // Out by the "…" row.
    await ui('pane-menu', key);
    await sleep(400);
    await ui('menu-pick', 'own-window');
    s = await until((x) => !!out(x), 10000);
    if (!s) return [false, 'the row "Open in its own window" opened no window'];
    seen.push('out by the "…" row');
    await sleep(800);
    let w = await ourPanel('windows-panel-out.txt');
    seen.push(w ? `its window ${w.hwnd} "${w.title}" ${rectOf(w)}` : 'its window not found among ours');
    if (!w) no('no window of ours titled "<panel>, Demo"');
    seen.push(await shotOf(w, '12-panel-window'));
    // A real press in its message box, then real keys.
    if (w) {
      // (On its text line, "Message Claude", left of centre: round 15's press at the bottom's
      // centre fell on the model picker below it.)
      await click(w.l + 90, w.b - 82);
      await sleep(400);
      keysFile('panel-keys.txt', 'typed in its own window');
      await eye('type', 'panel-keys.txt');
      let t = false;
      for (let i = 0; i < 24 && !t; i++) { t = /typed in its own window/.test(((await inWin({ cmd: 'state' }).catch(() => ({}))).state || {}).composer?.text || ''); if (!t) await sleep(250); }
      seen.push(t ? 'a real press in its box and real keys: the words are there' : 'the real press and keys did not reach its box');
      if (!t) no('typing in the panel window');
    }
    // Moved by its header (real drag on the empty part).
    if (w) {
      const a = await drv();
      await drag(w.l + (w.r - w.l) * 0.55, w.t + 18, w.l + (w.r - w.l) * 0.55 + 160, w.t + 18 + 90);
      await sleep(600);
      const b = await drv();
      const moved = a && b && Math.abs(b.bounds.x - a.bounds.x - 160) <= 24 && Math.abs(b.bounds.y - a.bounds.y - 90) <= 24;
      seen.push(`moved by its header: ${moved ? 'yes' : 'no'} (${a && JSON.stringify(a.bounds)} -> ${b && JSON.stringify(b.bounds)})`);
      if (!moved) no('moving it by its header');
      w = (await ourPanel('windows-panel-moved.txt')) || w;
      seen.push(await shotOf(w, '13-panel-moved'));
    }
    // Back by × (a real press on it).
    if (w) await click(w.r - 22, w.t + 18);
    let back = await until((x) => !out(x) && (x.panes || []).includes(key), 6000);
    if (!back) { await inWin({ cmd: 'ui', name: 'pane-close', args: [key] }); back = await until((x) => !out(x) && (x.panes || []).includes(key), 6000); seen.push(back ? 'back by × only by the driver (the real press did not act)' : 'never back'); if (!back) no('back by ×'); }
    else seen.push('back by a real press on ×');
    // Out by a drag of its header outside the main window, back by its icon let go over the workbench.
    s = await state();
    const leaf = (s.leaves || []).find((l) => l.key === key);
    let ws = await vmWindows('windows-before-drag.txt');
    const main = ourWindow(ws.list);
    if (leaf && main) {
      const hx = leaf.x + leaf.w - 220, hy = leaf.y + 20;
      // The main window fills the VM's screen: no real point lies outside it, so the drag out is the driver's.
      const full = main.l <= 0 && main.t <= 0 && main.r >= 1270;
      if (full) {
        await d.send({ cmd: 'mouse', kind: 'move', x: hx, y: hy });
        await d.send({ cmd: 'mouse', kind: 'down', x: hx, y: hy });
        await d.send({ cmd: 'mouse', kind: 'move', x: hx + 20, y: hy + 10, buttons: ['left'] });
        await d.send({ cmd: 'mouse', kind: 'move', x: -30, y: hy, buttons: ['left'] });
        await sleep(400);
        await d.send({ cmd: 'mouse', kind: 'up', x: -30, y: hy });
      } else await drag(main.l + hx, main.t + hy, main.l - 60, main.t + hy);
      s = await until((x) => !!out(x), 8000);
      seen.push(s ? `out by a drag let go outside (${full ? 'the driver\'s pointer: the main window fills the screen' : 'real'})` : 'the drag out opened no window');
      if (!s) no('out by a drag');
    } else no(`no leaf or main window for the drag (leaf ${!!leaf}, main ${!!main})`);
    if (out(await state())) {
      w = await ourPanel('windows-panel-drag.txt');
      s = await state();
      // Over another leaf of the workbench, clear of the panel window.
      const inside = (x, y) => w && x >= w.l && x <= w.r && y >= w.t && y <= w.b;
      // (Clear of the panel window if one is; round 15's drag out opened it over the whole screen,
      // and the icon is let go over the leaf's place on the screen all the same.)
      const others = (s.leaves || []).map((l) => ({ x: main.l + l.x + l.w / 2, y: main.t + l.y + l.h / 2, key: l.key })).filter((p) => p.key && p.key !== key);
      const other = others.find((p) => !inside(p.x, p.y)) || others[0];
      if (other && inside(other.x, other.y)) seen.push(`its window ${rectOf(w)} covers every other leaf: the icon let go over ${other.key} under it`);
      if (w && other) {
        await drag(w.l + 22, w.t + 18, other.x, other.y);
        back = await until((x) => !out(x), 6000);
        seen.push(back ? `back by its icon dragged over the workbench (real), onto ${other.key}` : 'the icon\'s real drag did not bring it back');
        if (!back) { await d.send({ cmd: 'ui', name: 'win-dock', args: [key, String(other.x - main.l), String(other.y - main.t)] }); back = await until((x) => !out(x), 6000); seen.push(back ? '…back by the driver\'s dock' : '…never back'); no('back by the icon'); }
      } else { no(`nothing to let the icon go over (window ${!!w}, another leaf ${!!other})`); await inWin({ cmd: 'ui', name: 'pane-close', args: [key] }); await until((x) => !out(x), 6000); }
    }
    // The lock with one out: it goes (Shut), and comes back after the PIN.
    await ui('pane-out', key);
    s = await until((x) => !!out(x), 8000);
    if (s) {
      await act('tray-pick', 'lock-full');
      s = await until((x) => D(x).lock?.on && PW(x).open.length === 0, 15000);
      ws = await vmWindows('windows-locked.txt');
      const shown = ws.list.filter((x) => x.ours && /, Demo$/.test(x.title));
      seen.push(s ? `locked: no panel window open (driver), ${shown.length} of ours titled for a panel on the screen` : 'locked: the panel window did not go');
      if (!s || shown.length) no('the panel window under the lock');
      seen.push(await picture('14-locked-one-out'));
      keysFile('pin-keys-2.txt', '2468{ENTER}');
      await eye('keys', 'pin-keys-2.txt');
      let u = await until((x) => !D(x).lock?.on, 10000);
      if (!u) { for (const k of ['2', '4', '6', '8', 'OK']) await act('lock-key', k); u = await until((x) => !D(x).lock?.on, 10000); seen.push('unlocked by the keypad'); }
      s = u && await until((x) => !!out(x), 15000);
      seen.push(s ? 'unlocked: it came back' : 'unlocked: it did not come back');
      if (!s) no('the panel window after the PIN');
    } else no('out by the row again, for the lock');
    // An idle panel window draws nothing for 5 s.
    if (out(await state())) {
      // (Settled first, as test/windows.mjs does: it has just come back after the PIN and takes its
      // content in (its chat's messages from the server); read once its draws stopped for 3 s, at most
      // 30 s, then each second for 5 s, the main window's beside it.)
      const t1 = Date.now();
      let a = await drv();
      for (let prev = a?.draws, since = Date.now(); Date.now() - t1 < 30000;) { await sleep(500); a = await drv(); if (a?.draws !== prev) { prev = a?.draws; since = Date.now(); } else if (Date.now() - since >= 3000) break; }
      const settled = Math.round((Date.now() - t1) / 100) / 10;
      const series = [];
      let b = a;
      // (With the pump's latest reasons and next deadlines: what wakes it, if anything does.)
      for (let i = 0; i < 5; i++) { await sleep(1000); const x = await state(), all = x.windows || []; b = all.find((v) => v.id === wname); series.push(`${b?.draws}/${all[0]?.draws} why ${JSON.stringify((D(x).pumpWhy || []).slice(-4))} due ${JSON.stringify(D(x).due)}`); }
      const still = a && b && a.draws === b.draws;
      seen.push(`idle for 5 s (settled after ${settled} s): draws ${a?.draws} -> ${b?.draws} (each second, panel/main: ${series.join(' ')})`);
      if (!still) no('an idle panel window drew');
      w = await ourPanel('windows-panel-idle.txt');
      seen.push(await shotOf(w, '15-panel-back-after-lock'));
      await inWin({ cmd: 'ui', name: 'pane-close', args: [key] });
      await until((x) => !out(x), 6000);
    }
    return [ok, seen.join('; ')];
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
