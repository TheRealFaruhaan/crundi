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
//   WIN_G_ONLY=1 ... node tools/win-check.mjs .bin/windows-before <out>
//                                         (G's step alone, on the build before G: it must fail there,
//                                         and work on .bin/windows; next-2-review/vm.md)
//   WIN_STEPS='<regex>' ...                (only the steps whose names match, with the start, the sign-in and the quit)
//   WIN_EYE=console ...                    (the eye started the old way, its console in front: round 8 shows why not)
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

// ─── A debug build (tools/build-windows.sh) compiles its shaders when it starts, from
// env!("CARGO_MANIFEST_DIR")/src/shaders.hlsl: a path of the build machine, read in the VM on the app's
// drive (a rooted "/home/..." is C:\home\...). Without it the renderer stops: "Creating DirectX render
// pipelines ... os error 3". So the two shader sources go there, from this tree (the same files), and the
// folder goes again in cleanUp. A release build has none of this. ───
let shaderTop = '';
function shadersForDebug() {
  const m = readFileSync(join(BUILD, 'crundi-v2.exe')).toString('latin1').match(/(\/[\x21-\x7e]*?\/vendor\/gpui-windows)src\/shaders\.hlsl/);
  if (!m) return;
  const dir = `C:${m[1].replace(/\//g, '\\')}\\src`, top = `C:\\${m[1].split('/')[1]}`;
  if (ps(`Test-Path '${top}'`).trim() !== 'False') { report.push({ name: 'the debug build\'s shader sources', ok: false, seen: `${top} is there already: not touched` }); return; }
  shaderTop = top;
  ps(`New-Item -ItemType Directory -Force '${dir}' | Out-Null`);
  const src = join(ROOT, 'native-v2', 'vendor', 'gpui-windows', 'src');
  scp([join(src, 'shaders.hlsl'), join(src, 'alpha_correction.hlsl'), `${VM}:${dir.replace(/\\/g, '/')}/`]);
  report.push({ name: 'the debug build\'s shader sources', ok: true, seen: `put at ${dir} (gone again at the end)` });
  // And its main thread: 1 MB of stack on Windows (the linker's default), which a debug build's first frame
  // overflows ("thread 'main' has overflowed its stack"); on Linux the same build has 8 MB. So the copy in the
  // VM gets 8 MB in its PE header (SizeOfStackReserve, optional header + 72), the build's own file not.
  const exe = win('app\\crundi-v2.exe');
  const seen = ps(`$f=[IO.File]::Open('${exe}','Open','ReadWrite'); $r=New-Object IO.BinaryReader($f); $f.Position=0x3c; $o=$r.ReadInt32()+24; $f.Position=$o; if ($r.ReadUInt16() -ne 0x20b) { 'not PE32+'; $f.Close(); exit 0 }; $f.Position=$o+72; $old=$r.ReadUInt64(); $f.Position=$o+72; $w=New-Object IO.BinaryWriter($f); $w.Write([UInt64]8388608); $w.Flush(); $f.Position=$o+72; $new=$r.ReadUInt64(); $f.Close(); "$old -> $new"`).trim();
  report.push({ name: 'the debug build\'s main-thread stack in the VM copy', ok: /-> 8388608$/.test(seen), seen: `SizeOfStackReserve ${seen}` });
}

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
    // (Round 8: which window is in front, in full; a window brought to the front by its handle; keys.)
    '  [DllImport("user32.dll")] static extern int GetClassName(IntPtr h, StringBuilder s, int n);',
    '  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);',
    '  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);',
    '  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool on);',
    '  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();',
    '  [DllImport("user32.dll")] static extern void keybd_event(byte v, byte s, uint f, UIntPtr e);',
    '  [StructLayout(LayoutKind.Sequential)] public struct PT { public int X, Y; }',
    '  [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr h, ref PT p);',
    '  public static string Fg() {',
    '    IntPtr h = GetForegroundWindow(); if (h == IntPtr.Zero) return "none";',
    '    uint p; GetWindowThreadProcessId(h, out p); var c = new StringBuilder(128); GetClassName(h, c, 128); var s = new StringBuilder(256); GetWindowText(h, s, 256);',
    '    string n = "?"; try { n = System.Diagnostics.Process.GetProcessById((int)p).ProcessName; } catch { }',
    '    return h.ToInt64().ToString("x") + " pid " + p + " " + n + " class " + c + (IsWindowVisible(h) ? " visible" : " hidden") + " [" + s + "]";',
    '  }',
    '  public static bool Front(long hv) {',
    '    IntPtr h = new IntPtr(hv); IntPtr fg = GetForegroundWindow(); uint pp; uint me = GetCurrentThreadId();',
    '    uint ft = fg == IntPtr.Zero ? 0 : GetWindowThreadProcessId(fg, out pp), tt = GetWindowThreadProcessId(h, out pp);',
    '    bool a1 = ft != 0 && ft != me && AttachThreadInput(me, ft, true), a2 = tt != me && tt != ft && AttachThreadInput(me, tt, true);',
    '    BringWindowToTop(h); SetForegroundWindow(h);',
    '    if (a1) AttachThreadInput(me, ft, false); if (a2) AttachThreadInput(me, tt, false);',
    '    Thread.Sleep(400); return GetForegroundWindow() == h;',
    '  }',
    '  public static long Biggest(uint pid) {',
    '    long best = 0; long area = -1;',
    '    EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p); R w; if (p == pid && IsWindowVisible(h) && GetWindow(h, 4) == IntPtr.Zero && GetWindowRect(h, out w)) { long a = (long)(w.Rt - w.L) * (w.B - w.T); if (a > area) { area = a; best = h.ToInt64(); } } return true; }, IntPtr.Zero);',
    '    return best;',
    '  }',
    '  public static string Client(long hv) { PT p = new PT(); ClientToScreen(new IntPtr(hv), ref p); return p.X + "," + p.Y; }',
    '  public static void Key(byte vk, bool up) { keybd_event(vk, 0, up ? 2u : 0u, UIntPtr.Zero); }',
    '  public static void Press(byte vk) { Key(vk, false); Thread.Sleep(60); Key(vk, true); }',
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
  // Round 8: the eye started hidden from the start (wscript runs PowerShell with window style 0), so it never
  // takes the front itself. Started as "powershell -WindowStyle Hidden" by the task, its console window came to
  // the front and then hid: the front window was the eye's own hidden console ("in front: none"), and keys sent
  // after a press (SendKeys) went to it. WIN_EYE=console starts it the old way (to show that).
  writeFileSync(join(NOTES, 'eye.vbs'), [
    'Set a = WScript.Arguments',
    's = ""',
    'For i = 0 To a.Count - 1',
    '  s = s & " " & a(i)',
    'Next',
    `CreateObject("WScript.Shell").Run "powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ${DIR}\\eye.ps1" & s, 0, True`,
    '',
  ].join('\r\n'));
  writeFileSync(join(NOTES, 'eye.ps1'), [
    'param($what, $arg, $arg2, $arg3, $arg4)',
    'Add-Type -AssemblyName System.Windows.Forms, System.Drawing',
    `$d = '${DIR}'`,
    '$note = @()',
    'try {',
    '  Add-Type -Path "$d\\wins.cs" -ReferencedAssemblies System.Drawing, System.Windows.Forms',
    // Ctrl and Shift: their virtual key and scan code (keybd_event).
    '  $keys = @{ ctrl = @(0x11, 0x1d); shift = @(0x10, 0x2a) }',
    // Our own client by its path, never another Crundi there: its biggest window (the main one).
    '  function Ours { $p = Get-Process crundi-v2 -ErrorAction Stop | Where-Object { $_.Path -like "$d\\app\\*" } | Select-Object -First 1; [Wins]::Biggest([uint32]$p.Id) }',
    '  function ToOurs { $h = Ours; $ok = [Wins]::Front($h); if (-not $ok) { $p = Get-Process crundi-v2 | Where-Object { $_.Path -like "$d\\app\\*" } | Select-Object -First 1; $ok = (New-Object -ComObject WScript.Shell).AppActivate($p.Id); Start-Sleep -Milliseconds 400 }; $ok }',
    '  if ($what -eq "screen") {',
    '    $b = [System.Windows.Forms.SystemInformation]::VirtualScreen',
    '    $bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height',
    '    $g = [System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($b.Left, $b.Top, 0, 0, $bmp.Size)',
    '    $bmp.Save("$d\\out\\$arg", [System.Drawing.Imaging.ImageFormat]::Png); $g.Dispose(); $bmp.Dispose()',
    '  } elseif ($what -eq "windows") {',
    '    $info = @{}; Get-Process | ForEach-Object { $info[[uint32]$_.Id] = "$($_.ProcessName)|$($_.Path)" }',
    '    [Wins]::All() | ForEach-Object { $id = [uint32]($_.Split(" ")[0]); "$_ <$($info[$id])>" } | Out-File -Encoding utf8 "$d\\out\\$arg"',
    '  } elseif ($what -eq "shot") { $note += [Wins]::Shot([Convert]::ToInt64($arg2, 16), "$d\\out\\$arg")',
    '  } elseif ($what -eq "click") { [Wins]::Click([int]$arg, [int]$arg2); Start-Sleep -Milliseconds 300',
    '  } elseif ($what -eq "drag") { [Wins]::Drag([int]$arg, [int]$arg2, [int]$arg3, [int]$arg4)',
    // A window to the front by its handle, as a switch to it does (round 8).
    '  } elseif ($what -eq "front") { $note += "front=$([Wins]::Front([Convert]::ToInt64($arg, 16)))"',
    '  } elseif ($what -eq "client") { $note += "client=$([Wins]::Client([Convert]::ToInt64($arg, 16)))"',
    '  } elseif ($what -eq "fg") {',
    // Ctrl or Shift ($arg: ctrl, shift) pressed and held by Windows' own input; "hold" with our client
    // brought to the front first, "down" wherever the front is; "up"/"letgo" let go ("all": both, F45).
    '  } elseif ($what -in "hold","down") {',
    '    $k = $keys[$arg]; if (-not $k) { throw "hold what? $arg" }',
    '    if ($what -eq "hold") { $note += "front=$(ToOurs)" }',
    '    [Wins]::Key([byte]$k[0], $false)',
    '  } elseif ($what -in "letgo","up") {',
    '    foreach ($n in $(if ($arg -eq "all") { "ctrl","shift" } else { ,$arg })) { $k = $keys[$n]; if ($k) { [Wins]::Key([byte]$k[0], $true) } }',
    // One key pressed and let go, by its virtual key (hex: 41 is A).
    '  } elseif ($what -eq "press") { [Wins]::Press([Convert]::ToByte($arg, 16)); Start-Sleep -Milliseconds 200',
    '  } elseif ($what -eq "type") {',
    '    [System.Windows.Forms.SendKeys]::SendWait([IO.File]::ReadAllText("$d\\$arg"))',
    '  } elseif ($what -eq "keys") {',
    '    $note += "front=$(ToOurs)"',
    '    [System.Windows.Forms.SendKeys]::SendWait([IO.File]::ReadAllText("$d\\$arg"))',
    '  }',
    // Whatever the action: which window is in front after it (round 8: the keys go there).
    '  $note += "fg $([Wins]::Fg())"',
    '  ($note -join "; ") | Out-File -Encoding utf8 "$d\\eye-note.txt"',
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
/** A key held by `eye('hold')` and not let go of all since: `cleanup` lets go (F59). */
let keysDown = false;
/** The eye in the desktop session (a task of its own, run and waited for). */
const EYE_MODE = process.env.WIN_EYE || 'hidden';
async function eye(what, arg = '', { mode = EYE_MODE } = {}) {
  if (LOCAL) return what === 'keys' ? 'local: no real keys here' : 'local: no screen';
  if (what === 'hold' || what === 'down') keysDown = true;
  if ((what === 'letgo' || what === 'up') && arg === 'all') keysDown = false;
  ps(`Remove-Item -ErrorAction SilentlyContinue '${win('eye-done.txt')}','${win('eye-note.txt')}'; exit 0`);
  const run = mode === 'console' ? `powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ${win('eye.ps1')}` : `wscript.exe ${win('eye.vbs')}`;
  ps(`schtasks /create /tn ${EYE} /tr '${run} ${what} ${arg}' /sc once /st 23:59 /it /f`);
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
/** The window in front after an eye's act, from its note ("fg <hwnd> pid <pid> <name> class <class> visible [<title>]"). */
const fgOf = (e) => (String(e).match(/fg (.*)$/) || [])[1] || String(e);
const fgClient = (e) => { const m = String(e).match(/client=(-?\d+),(-?\d+)/); return m ? [Number(m[1]), Number(m[2])] : null; };
const isFg = (e, w) => !!w && new RegExp(`fg 0*${w.hwnd} `).test(String(e));
/** The desktop session's windows and the Crundi-like processes of any session (ssh). */
async function screenWindows(file) {
  if (LOCAL) return 'local';
  const ws = await vmWindows(file);
  const procs = ps('(Get-Process | Where-Object { $_.ProcessName -match \'crundi\' -or ($_.Path -and $_.Path -match \'crundi\') } | ForEach-Object { $_.ProcessName + \':\' + $_.Id + \':session \' + $_.SessionId + \':\' + $_.Path }) -join \' | \'; exit 0', { ok: true }).trim();
  return `windows: ${windowsWords(ws)}; processes ${procs || 'none'}`;
}
// WIN_G_ONLY=1: only what G's step needs (start, sign in, a chat pane, G itself, quit), as for the
// build before G (.bin/windows-before): the other steps are reported as skipped.
const G_ONLY = !!process.env.WIN_G_ONLY;
const G_STEPS = /^(the app starts|it signs in|a chat with text|Ctrl held as a panel window|quitting ends)/;
// WIN_STEPS=<regex>: only the steps whose names match (and the start and sign-in), to look again at one.
const ONLY = process.env.WIN_STEPS ? new RegExp(`^(the app starts|it signs in|quitting ends)|${process.env.WIN_STEPS}`) : null;
async function step(name, f) {
  if (ONLY && !ONLY.test(name)) { report.push({ name, ok: true, seen: 'skipped (WIN_STEPS)' }); say('skip', name); return true; }
  if (G_ONLY && !G_STEPS.test(name)) { report.push({ name, ok: true, seen: 'skipped (WIN_G_ONLY)' }); say('skip', name); return true; }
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
    scp([join(NOTES, 'build.tar'), join(NOTES, 'run.cmd'), join(NOTES, 'eye.ps1'), join(NOTES, 'eye.vbs'), join(NOTES, 'wins.cs'), `${VM}:crundi-wincheck/`]);
    rmSync(join(NOTES, 'build.tar'), { force: true });
    ps(`tar -xf '${win('build.tar')}' -C '${win('app')}'; Remove-Item '${win('build.tar')}'`);
    say('copied:', ps(`(Get-ChildItem -Recurse '${win('app')}' | Measure-Object -Sum Length).Sum`).trim(), 'bytes');
    shadersForDebug();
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
  // Round 8: why the front window read "none" (F69). Our main window brought to the front by its handle, then
  // which window is in front as seen by an eye started hidden (wscript), then by one started the old way
  // (powershell -WindowStyle Hidden: its console comes to the front, then hides), then hidden again.
  await step('the eye: which window is in front, the eye started hidden or the old way (F69)', async () => {
    if (LOCAL) return [true, 'local: no screen'];
    const main = ourWindow((await vmWindows('windows-eye.txt')).list);
    if (!main) return [false, 'no window of ours'];
    const e1 = await eye('front', main.hwnd);
    const e2 = await eye('fg');
    const e3 = await eye('fg', '', { mode: 'console' });
    const e4 = await eye('fg');
    const e5 = await eye('front', main.hwnd);
    const hiddenOk = isFg(e2, main);
    return [hiddenOk, `our main window ${main.hwnd}; brought to the front by its handle: ${fgOf(e1)}; seen by a hidden eye: ${fgOf(e2)}${hiddenOk ? ' (ours)' : ''}; seen by an eye started the old way: ${fgOf(e3)}; then by a hidden eye: ${fgOf(e4)}; ours again: ${fgOf(e5)}`];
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
      // Round 8: first as a person does it, a real press only (does the press bring it to the front?), the
      // window in front said after each act; then, if the words did not come, brought to the front by its
      // handle and again.
      const textNow = async () => (((await inWin({ cmd: 'state' }).catch(() => ({}))).state || {}).composer?.text || '');
      const typed = async (words) => { for (let i = 0; i < 24; i++) { if ((await textNow()).includes(words)) return true; await sleep(250); } return false; };
      const e0 = await eye('fg');
      seen.push(`in front before: ${fgOf(e0)}`);
      const e1 = await click(w.l + 90, w.b - 82);
      seen.push(`after a real press in its box: ${fgOf(e1)}${isFg(e1, w) ? ' (the panel window)' : ''}`);
      keysFile('panel-keys.txt', 'typed in its own window');
      const e2 = await eye('type', 'panel-keys.txt');
      seen.push(`after the keys: ${fgOf(e2)}`);
      let t = await typed('typed in its own window');
      seen.push(t ? 'a real press in its box and real keys: the words are there' : 'the real press and keys did not reach its box');
      if (!t) {
        const e3 = await eye('front', w.hwnd);
        seen.push(`brought to the front by its handle: ${fgOf(e3)}`);
        const e4 = await click(w.l + 90, w.b - 82);
        seen.push(`a real press again: ${fgOf(e4)}`);
        keysFile('panel-keys-2.txt', ' and again');
        const e5 = await eye('type', 'panel-keys-2.txt');
        seen.push(`the keys again: ${fgOf(e5)}`);
        const t2 = await typed('and again');
        seen.push(t2 ? 'then the words are there' : 'still not there');
        no('typing in the panel window after a real press alone');
        const main = (await state()).composer?.text || '';
        seen.push(`the main window's composer: ${JSON.stringify(main.slice(0, 80))}; the panel window's: ${JSON.stringify((await textNow()).slice(0, 80))}`);
      }
    }
    // Moved by its header (real drag on the empty part).
    if (w) {
      const a = await drv();
      // (Left when 160 to the right would take its × off the VM's 1280-wide screen: round 8, a 619-wide window
      // moved to 826..1445, and the real press on × then fell outside the screen.)
      const dx = w.r + 160 > 1280 ? -160 : 160;
      await drag(w.l + (w.r - w.l) * 0.55, w.t + 18, w.l + (w.r - w.l) * 0.55 + dx, w.t + 18 + 90);
      await sleep(600);
      const b = await drv();
      const moved = a && b && Math.abs(b.bounds.x - a.bounds.x - dx) <= 24 && Math.abs(b.bounds.y - a.bounds.y - 90) <= 24;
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
  // Round 8, card 1d1c2d01c0435cac's open item (c56be91ff29b6d95): with Ctrl or Shift held as a window comes
  // to the front, the key still applies, with real input, the result read from the composer's text (the
  // driver has no selection: what replaces it shows it). A panel window brought to the front by its handle
  // (a switch to it), then the main window coming to the front as a panel window closes. Ctrl: hold, the
  // window to the front, A (all selected), let go, x: the text is "x". Shift: a caret at the start (a real
  // press), the other window to the front, hold, this one to the front, a real press after the end (the
  // selection extends to it), let go, z: the text is "z"; a real press at the start (a caret only), a: "az"
  // (lowercase: Shift is not stuck).
  await step('Ctrl+A and Shift with a press as a window comes to the front, real keys and mouse (c56be91ff29b6d95)', async () => {
    await ui('tab', 'workbench');
    let s = await state();
    const panes = s.panes || [];
    const PWo = (x) => (x.panelWindows || { open: [] }).open || [];
    const openKeys = PWo(s).map((w) => w.key);
    const chat = [...panes, ...openKeys].find((k) => k.startsWith('live:'));
    const other = [...panes, ...openKeys].find((k) => k !== chat && !k.startsWith('live:'));
    if (!chat) return [false, `no chat pane (panes ${JSON.stringify(panes)})`];
    const seen = [];
    let ok = true;
    const isOut = (x, k) => PWo(x).some((w) => w.key === k);
    const inW = (k, cmd) => d.send({ ...cmd, window: `demo/${k}` });
    const uiIn = (k, n, ...a) => (k ? inW(k, { cmd: 'ui', name: n, args: a.map(String) }) : ui(n, ...a));
    // (The main window's: the chat pane given the bench's focus first; a pane that came back from its own
    // window has it, and the driver reads the focused chat's composer. GPUI's own focus, where keys go, is not moved.)
    const mainText = async () => { await ui('pane-focus', chat).catch(() => {}); await sleep(200); return textOf(null); };
    const textOf = async (k) => ((k ? ((await inW(k, { cmd: 'state' }).catch(() => ({}))).state) : await state().catch(() => ({}))) || {}).composer?.text;
    const out = async (k) => { if (isOut(await state(), k)) return true; await ui('pane-menu', k); await sleep(400); await ui('menu-pick', 'own-window'); return !!(await until((x) => isOut(x, k), 10000)); };
    const back = async (k) => { if (!isOut(await state(), k)) return true; await inW(k, { cmd: 'ui', name: 'pane-close', args: [k] }); return !!(await until((x) => !isOut(x, k), 8000)); };
    const WORDS = 'one two three four';
    // Our windows: the main one (the biggest) and the other (a panel window), by handle.
    const wins = async (f) => { const l = (await vmWindows(f)).list.filter((w) => w.ours); const main = ourWindow(l); return { main, panel: l.find((w) => w !== main) }; };
    // A screen point on the composer's text line of window k (null: the main one): its start (before the
    // first letter) or past its end, from the "Ask" chip under it (find: window pixels) and the client's origin.
    const textPoint = async (k, w, where) => {
      // (The paperclip, "Attach a file": the permission chip's words change, Ask or Manual.)
      const f = await uiIn(k, 'find', 'Attach a file');
      if (!f?.ok) return null;
      const c = (fgClient(await eye('client', w.hwnd)) || [w.l, w.t]);
      const y = c[1] + f.y + f.h / 2 - 43;
      return [c[0] + f.x + (where === 'start' ? -6 : 250), y];
    };
    const press = (vk) => eye('press', vk);
    const result = (name, got, want) => { const good = got === want; ok = ok && good; seen.push(`${name}: the text ${JSON.stringify(got)}${good ? '' : ` (wanted ${JSON.stringify(want)}: FAILS)`}`); return good; };
    if (LOCAL) {
      // Here: the driver's part only (out, the words in, back), no real keys.
      const o = await out(chat);
      await uiIn(chat, 'composer-text', WORDS);
      const t = await textOf(chat);
      const b = await back(chat);
      return [o && t === WORDS && b, `local: out ${o}, the words in its composer ${JSON.stringify(t)}, back ${b}; no real keys here`];
    }
    try {
      // ── A panel window coming to the front (by its handle) ──
      if (!(await out(chat))) return [false, 'the chat did not open in its own window'];
      await sleep(800);
      let W = await wins('windows-item-out.txt');
      if (!W.main || !W.panel) return [false, `our windows: main ${W.main?.hwnd}, panel ${W.panel?.hwnd}`];
      seen.push(`main ${W.main.hwnd}, the panel window ${W.panel.hwnd} "${W.panel.title}"`);
      // Ctrl.
      await uiIn(chat, 'composer-text', WORDS);
      await uiIn(chat, 'composer-focus');
      seen.push(`ctrl: main to the front: ${fgOf(await eye('front', W.main.hwnd))}`);
      await eye('down', 'ctrl');
      const ef = await eye('front', W.panel.hwnd);
      seen.push(`ctrl held, the panel window to the front: ${fgOf(ef)}${isFg(ef, W.panel) ? '' : ' (NOT in front)'}`);
      await press('41');
      await sleep(300);
      seen.push(`after A: ${JSON.stringify(await textOf(chat))}`);
      await eye('up', 'ctrl');
      await press('58');
      await sleep(400);
      result('ctrl, the panel window: let go, x', await textOf(chat), 'x');
      // Shift.
      await uiIn(chat, 'composer-text', WORDS);
      const a0 = await textPoint(chat, W.panel, 'start'), a1 = await textPoint(chat, W.panel, 'end');
      if (!a0 || !a1) { ok = false; seen.push('shift: the composer\'s place not found (no "Attach a file")'); } else {
        await eye('front', W.panel.hwnd);
        seen.push(`shift: a real press at the start (${a0.map(px)}): ${fgOf(await click(...a0))}`);
        seen.push(`main to the front: ${fgOf(await eye('front', W.main.hwnd))}`);
        await eye('down', 'shift');
        const es = await eye('front', W.panel.hwnd);
        seen.push(`shift held, the panel window to the front: ${fgOf(es)}${isFg(es, W.panel) ? '' : ' (NOT in front)'}`);
        await click(...a1);
        await eye('up', 'shift');
        await press('5A');
        await sleep(400);
        result('shift, the panel window: a press past the end, let go, z', await textOf(chat), 'z');
        await click(...a0);
        await press('41');
        await sleep(400);
        result('then a press at the start (a caret only), a', await textOf(chat), 'az');
      }
      await eye('up', 'all');
      // ── The main window coming to the front as a panel window closes ──
      if (!(await back(chat))) { ok = false; seen.push('the chat did not come back'); return [ok, seen.join('; ')]; }
      if (!other) { seen.push('the main window: no second pane to take out (not run)'); return [ok, seen.join('; ')]; }
      await sleep(600);
      W = await wins('windows-item-back.txt');
      await eye('front', W.main.hwnd);
      await ui('composer-text', WORDS);
      await ui('composer-focus');
      const m0 = await textOf(null);
      if (m0 !== WORDS) { ok = false; seen.push(`the main window's composer is not the chat's (${JSON.stringify(m0)}): not run`); return [ok, seen.join('; ')]; }
      // Ctrl.
      if (!(await out(other))) return [false, `${seen.join('; ')}; ${other} did not open in its own window`];
      await sleep(800);
      let P = (await wins('windows-item-other.txt')).panel;
      if (P) seen.push(`ctrl: ${other} in its own window, to the front: ${fgOf(await eye('front', P.hwnd))}`);
      await eye('down', 'ctrl');
      await back(other);
      await sleep(500);
      const em = await eye('fg');
      seen.push(`ctrl held, the panel window closed: ${fgOf(em)}${isFg(em, W.main) ? ' (the main window)' : ' (NOT the main window)'}`);
      await press('41');
      await sleep(300);
      await eye('up', 'ctrl');
      await press('58');
      await sleep(400);
      result('ctrl, the main window: A, let go, x', await mainText(), 'x');
      // Shift.
      await ui('composer-text', WORDS);
      const b0 = await textPoint(null, W.main, 'start'), b1 = await textPoint(null, W.main, 'end');
      if (!b0 || !b1) { ok = false; seen.push('shift: the main composer\'s place not found'); } else {
        await eye('front', W.main.hwnd);
        seen.push(`shift: a real press at the start (${b0.map(px)}): ${fgOf(await click(...b0))}`);
        if (!(await out(other))) return [false, `${seen.join('; ')}; ${other} did not open again`];
        await sleep(800);
        P = (await wins('windows-item-other-2.txt')).panel;
        if (P) await eye('front', P.hwnd);
        await eye('down', 'shift');
        await back(other);
        await sleep(500);
        const es2 = await eye('fg');
        seen.push(`shift held, the panel window closed: ${fgOf(es2)}${isFg(es2, W.main) ? ' (the main window)' : ' (NOT the main window)'}`);
        await click(...b1);
        await eye('up', 'shift');
        await press('5A');
        await sleep(400);
        result('shift, the main window: a press past the end, let go, z', await mainText(), 'z');
        await click(...b0);
        await press('41');
        await sleep(400);
        result('then a press at the start, a', await mainText(), 'az');
      }
    } finally {
      await eye('up', 'all');
      await ui('composer-text', '').catch(() => {});
    }
    return [ok, `${seen.join('; ')}; ${await picture('16-item-after')}`];
  });
  await step('Ctrl held as a panel window comes and goes is let go after (next-2.md G)', async () => {
    // next-2.md G (F38): read by each window's modifiers-changed listener (the driver's `heard`:
    // how many reports it heard and the last), not by `held` (window.modifiers(), which GPUI sets
    // from the system on every activation, patched or not). For Ctrl, then for Shift: held in the
    // main window; a panel window comes to the front (activated with the app borrowed: the driver's
    // "Open in its own window"); its listener must hear the key held (unpatched, the report sent
    // inside WM_ACTIVATE is lost: it hears nothing); let go there; the panel window closed (the
    // main window activated, the app borrowed): the main window's listener must hear it let go
    // (unpatched, it keeps the key held). Run on the build before G (.bin/windows-before) it
    // fails; on the final build (.bin/windows) it works.
    if (LOCAL) return [true, 'local: no real keys here'];
    await ui('tab', 'workbench');
    let s = await state();
    const key = (s.panes || []).find((k) => k.startsWith('live:'));
    if (!key) return [false, `no chat pane (panes ${JSON.stringify(s.panes)})`];
    const wname = `demo/${key}`;
    const isOut = (x) => ((x.panelWindows || {}).open || []).some((w) => w.key === key);
    const heardIn = (x, id) => ((x.windows || []).find((w) => id ? w.id === id : w.main) || {}).heard || { count: 0, last: {} };
    const prop = { ctrl: 'control', shift: 'shift' };
    const seen = [];
    let ok = true;
    try {
      for (const k of ['ctrl', 'shift']) {
        const p = prop[k];
        const e1 = await eye('hold', k);
        const held = await until((x) => heardIn(x).last[p], 6000);
        if (!held) { ok = false; seen.push(`${k}: held by Windows' input, not heard in the main window (eye: ${e1}; heard ${JSON.stringify(heardIn(await state()))})`); break; }
        await ui('pane-menu', key);
        await sleep(400);
        await ui('menu-pick', 'own-window');
        s = await until(isOut, 10000);
        if (!s) { ok = false; seen.push(`${k}: the panel window did not open`); break; }
        // Its listener, after it came to the front with the key held (the report goes after WM_ACTIVATE).
        s = await until((x) => heardIn(x, wname).last[p], 4000) || await state();
        const front = heardIn(s, wname);
        const frontOk = !!front.last[p];
        seen.push(`${k}: the panel window in front with ${k} held: its listener heard ${front.count} report(s), the last ${frontOk ? `${k} held` : `${k} NOT held (the bug: the report was lost)`}`);
        const e2 = await eye('letgo', k);
        await sleep(600);
        const after = heardIn(await state(), wname);
        seen.push(`${k} let go there (eye: ${e2}): it heard ${after.count}, ${after.last[p] ? `${k} still held` : 'let go'}`);
        const before = heardIn(await state()).count;
        await d.send({ cmd: 'ui', name: 'pane-close', args: [key], window: wname });
        s = await until((x) => !isOut(x), 8000);
        // The main window's listener, after it came back to the front.
        s = await until((x) => !heardIn(x).last[p] && heardIn(x).count > before, 4000) || await state();
        const main = heardIn(s);
        const mainOk = !main.last[p];
        seen.push(`the panel window ${s && !isOut(s) ? 'closed' : 'still open'}: the main window (active ${(s.window || {}).active}) heard ${main.count - before} more, the last ${mainOk ? `${k} let go` : `${k} STILL HELD (the bug)`}`);
        ok = ok && frontOk && mainOk && !isOut(s);
        await sleep(800);
      }
    } finally {
      // (Whatever happened above: neither key left down in the VM's desktop, F45.)
      await eye('letgo', 'all');
    }
    return [ok, `${seen.join('; ')}; ${await picture('13-ctrl-after')}`];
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

// Once, whoever asks first (the end, the time limit, a signal).
let cleaning = null;
const cleanup = () => (cleaning ||= cleanUp());
async function cleanUp() {
  try { d?.close(); } catch { /* gone */ }
  if (LOCAL) { try { localApp?.kill(); } catch { /* gone */ } }
  else if (DIR) {
    // Stopped in the middle of the held keys (the time limit, a signal, a throw): neither Ctrl nor Shift
    // left down in the VM's desktop, where the owner's Crundi runs (F45, F59). Before the eye's task goes.
    if (keysDown) { try { say('Ctrl and Shift let go:', await eye('letgo', 'all')); } catch (e) { say('Ctrl and Shift NOT let go:', String(e.message).slice(0, 200)); } }
    try {
      // What was left running (a failed quit) is stopped by its id, then the log and the pictures come back.
      ps('Get-Process crundi-v2,crundi-browser-host -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.Id -Force }', { ok: true });
      await sleep(1500);
      scp(['-r', `${VM}:crundi-wincheck/out/.`, OUT]);
    } catch (e) { say('pictures not fetched:', String(e.message).slice(0, 200)); }
    try { scp([`${VM}:crundi-wincheck/app.log`, join(OUT, 'app.log')]); } catch { /* none */ }
    for (const t of [TASK, EYE]) ps(`schtasks /delete /tn ${t} /f`, { ok: true });
    ps(`Remove-Item -Recurse -Force '${DIR}'`, { ok: true });
    if (shaderTop) ps(`Remove-Item -Recurse -Force '${shaderTop}'`, { ok: true });
    report.push({ name: 'the VM left as it was', ok: true, seen: `folder gone: ${ps(`Test-Path '${DIR}'`, { ok: true }).trim() === 'False'}${shaderTop ? `; ${shaderTop} gone: ${ps(`Test-Path '${shaderTop}'`, { ok: true }).trim() === 'False'}` : ''}; tasks: ${Number(ps(`@(Get-ScheduledTask -TaskName ${TASK},${EYE} -ErrorAction SilentlyContinue).Count`, { ok: true }).trim()) ? 'still there' : 'gone'}` });
  }
  if (master) { try { execFileSync('ssh', ['-p', '2222', ...SSHO, '-O', 'exit', VM], { stdio: 'ignore' }); } catch { /* gone */ } try { master.kill(); } catch { /* gone */ } }
  if (serverPid) { try { process.kill(serverPid); } catch { /* gone */ } }
  page.close();
  await sleep(1000);
  for (const f of [`/tmp/crundi-devtest-${SRV}`, `/tmp/crundi-devtest-${SRV}-home`]) rmSync(f, { recursive: true, force: true });
  rmSync(NOTES, { recursive: true, force: true });
  // (Which build: its FROM, "before G" for .bin/windows-before.)
  const from = !LOCAL && existsSync(join(BUILD, 'FROM')) ? readFileSync(join(BUILD, 'FROM'), 'utf8').trim().replace(/\n/g, '; ') : '';
  const md = ['# The Windows check', '', `Build: ${LOCAL || BUILD}${from ? ` (FROM: ${from})` : ''}${G_ONLY ? ' (WIN_G_ONLY)' : ''}`, '', ...report.map((r) => `- **${r.ok ? 'works' : 'FAILS'}**: ${r.name}. ${r.seen}`), ''].join('\n');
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
