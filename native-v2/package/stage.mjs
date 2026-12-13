#!/usr/bin/env node
// Lay out one install folder (package/CONTRACT.md, "Install layout"), the
// same on Linux and Windows, for the .deb and the NSIS installer to wrap:
//
//   crundi[.exe] | crundi-client[.exe]   the native client (crundi-v2, renamed)
//   crundi-browser-host[.exe] + CEF's files
//   crundi-worker[.exe]                  the worker from worker/
//   version                              package.json's version (the client reads it: lifecycle::version)
//   node/                                Node 22 (Linux node/bin/node, Windows node/node.exe); all-in-one only
//   server/                              src/, app/vendor/ and app/homepool-node.js, scripts/, skills/, assets/, package.json,
//                                        .env.example and the production node_modules (built for that Node)
//
//   node native-v2/package/stage.mjs --out DIR --edition full|client
//        --bin DIR      the native release folder (crundi-v2, crundi-browser-host)
//        --cef DIR      CEF's distribution (fetch-cef.mjs)
//        --worker FILE  the built crundi-worker
//        --node DIR     an unpacked Node 22 for the target OS (all-in-one)
//        [--modules DIR] a server/node_modules already installed (skips npm ci)
//        [--version V]  the version (default package.json's)
//
// The edition is only whether server/ exists (CONTRACT.md, "Editions").

import { writeFileSync, readFileSync, cpSync, existsSync, mkdirSync, readdirSync, rmSync, copyFileSync, chmodSync, statSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
const need = (k) => { if (!args[k]) { console.error(`stage.mjs: --${k} is required`); process.exit(2); } return resolve(args[k]); };

const win = process.platform === 'win32';
const exe = (n) => (win ? `${n}.exe` : n);
const out = need('out');
const edition = args.edition || 'full';
const full = edition === 'full';
const bin = need('bin');
const cef = need('cef');
const worker = need('worker');

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

// The binaries. Linux release builds carry their debug info (588 MB for the
// client): strip the copies, never the build folder's own.
const put = (from, to) => {
  if (!win && process.env.STAGE_NO_STRIP !== '1') {
    try { execFileSync('strip', ['--strip-unneeded', '-o', to, from]); chmodSync(to, 0o755); return; } catch { /* no strip: copy */ }
  }
  copyFileSync(from, to);
  if (!win) chmodSync(to, 0o755);
};
put(join(bin, exe('crundi-v2')), join(out, exe(full ? 'crundi' : 'crundi-client')));
put(join(bin, exe('crundi-browser-host')), join(out, exe('crundi-browser-host')));
put(worker, join(out, exe('crundi-worker')));
// Windows: Microsoft's C++ runtime beside the programs (app-local, as
// Microsoft allows). The client, the browser host, the worker and the
// bundled ONNX runtime link against it, and a fresh Windows has none:
// without these the app would not start ("VCRUNTIME140_1.dll was not
// found"). Taken from the build machine's Visual Studio redistributable
// folder (or CRUNDI_VC_REDIST); a Windows stage without them fails.
if (win) {
  const crt = vcRuntimeDir();
  if (!crt) { console.error('stage.mjs: the Visual C++ runtime (Microsoft.VC14*.CRT) was not found; set CRUNDI_VC_REDIST to its folder'); process.exit(1); }
  const dlls = readdirSync(crt).filter((f) => /\.dll$/i.test(f));
  for (const f of dlls) copyFileSync(join(crt, f), join(out, f));
  for (const must of ['vcruntime140.dll', 'vcruntime140_1.dll', 'msvcp140.dll']) {
    if (!existsSync(join(out, must))) { console.error(`stage.mjs: ${must} is missing from the Visual C++ runtime at ${crt}`); process.exit(1); }
  }
  console.log(`stage.mjs: the Visual C++ runtime (${dlls.length} files) from ${crt}`);
}
// The release's version, for the client to report and the updater to compare.
const version = (args.version || JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8')).version).replace(/^v/, '');
writeFileSync(join(out, 'version'), `${version}\n`);

// CEF next to the host, as native-gpui/scripts/stage-cef.mjs stages it (real copies).
const skip = new Set(['include', 'cmake', 'libcef_dll', 'CMakeLists.txt', 'CREDITS.html', 'archive.json', 'README.txt', 'LICENSE.txt',
  // The browser host runs CEF with no_sandbox (browser-host/src/host.rs): no setuid helper.
  'chrome-sandbox']);
for (const f of readdirSync(cef)) {
  if (skip.has(f) || /\.lib$/i.test(f) || /^cef_sandbox/i.test(f)) continue;
  cpSync(join(cef, f), join(out, f), { recursive: true, dereference: true });
  // CEF's Linux libraries come with their symbols (libcef.so is 1.4 GB): strip the copies.
  if (!win && /\.so(\.\d+)*$/.test(f) && process.env.STAGE_NO_STRIP !== '1') {
    try { execFileSync('strip', ['--strip-unneeded', join(out, f)]); } catch { /* no strip */ }
  }
}
// Only the English UI locale, as Electron's packages ship (electronLanguages).
const locales = join(out, 'locales');
if (existsSync(locales)) for (const f of readdirSync(locales)) if (!/^en-US\./.test(f)) rmSync(join(locales, f), { recursive: true, force: true });

if (full) {
  // Node 22 for the server.
  const nodeSrc = need('node');
  if (win) { mkdirSync(join(out, 'node')); copyFileSync(join(nodeSrc, 'node.exe'), join(out, 'node', 'node.exe')); }
  else { mkdirSync(join(out, 'node', 'bin'), { recursive: true }); put(join(nodeSrc, 'bin', 'node'), join(out, 'node', 'bin', 'node')); }
  for (const f of ['LICENSE']) if (existsSync(join(nodeSrc, f))) copyFileSync(join(nodeSrc, f), join(out, 'node', f));

  // The server, as Electron's package carries it (package.json "files" and extraResources).
  const server = join(out, 'server');
  mkdirSync(server);
  const notTests = (src) => !/[\\/]app[\\/]voice-wake[\\/]test-[^\\/]*\.mjs$/.test(src) && !/[\\/]\.env$/.test(src);
  for (const d of ['src', 'scripts', 'skills', 'assets']) cpSync(join(repo, d), join(server, d), { recursive: true, filter: notTests });
  cpSync(join(repo, 'app', 'vendor'), join(server, 'app', 'vendor'), { recursive: true });
  // The server imports the homepool frame format from app/ (src/homepool.js, homepool-service.js).
  copyFileSync(join(repo, 'app', 'homepool-node.js'), join(server, 'app', 'homepool-node.js'));
  for (const f of ['package.json', 'package-lock.json', '.npmrc', '.env.example']) copyFileSync(join(repo, f), join(server, f));

  if (args.modules) {
    cpSync(resolve(args.modules), join(server, 'node_modules'), { recursive: true, verbatimSymlinks: true });
  } else {
    // The production node_modules, native modules built by this Node (22):
    // node-pty and node-screenshots run in the server, never in Electron.
    const npm = win ? 'npm.cmd' : 'npm';
    execFileSync(npm, ['ci', '--omit=dev', '--no-audit', '--no-fund'], { cwd: server, stdio: 'inherit', shell: win });
  }
  // The payloads npm can quietly fail to fetch (release.yml has the story).
  const payloads = win
    ? ['node_modules/cloudflared/bin/cloudflared.exe', 'node_modules/node-pty/prebuilds/win32-x64/winpty-agent.exe']
    : ['node_modules/cloudflared/bin/cloudflared'];
  for (const p of payloads) {
    const f = join(server, p);
    if (!existsSync(f) || statSync(f).size === 0) { console.error(`stage.mjs: missing ${p}`); process.exit(1); }
  }
  pruneModules(join(server, 'node_modules'), win ? 'win32' : process.platform, 'x64');
}
console.log(out);

/** The x64 Visual C++ runtime folder (Microsoft.VC14x.CRT) of the newest Visual Studio, or ''. */
function vcRuntimeDir() {
  if (process.env.CRUNDI_VC_REDIST && existsSync(process.env.CRUNDI_VC_REDIST)) return process.env.CRUNDI_VC_REDIST;
  const roots = [];
  if (process.env.VCToolsRedistDir) roots.push(process.env.VCToolsRedistDir);
  const vswhere = join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft Visual Studio', 'Installer', 'vswhere.exe');
  if (existsSync(vswhere)) {
    try {
      const inst = execFileSync(vswhere, ['-latest', '-products', '*', '-property', 'installationPath'], { encoding: 'utf8' }).trim();
      const base = join(inst, 'VC', 'Redist', 'MSVC');
      if (inst && existsSync(base)) for (const v of readdirSync(base).sort().reverse()) roots.push(join(base, v));
    } catch { /* no Visual Studio found */ }
  }
  for (const r of roots) {
    const x64 = join(r, 'x64');
    if (!existsSync(x64)) continue;
    const crt = readdirSync(x64).filter((d) => /^Microsoft\.VC\d+\.CRT$/.test(d)).sort().reverse()[0];
    if (crt) return join(x64, crt);
  }
  return '';
}

/**
 * What an install never needs from node_modules (thousands of files that
 * made the Windows install slow): other systems' native binaries
 * (onnxruntime-node, node-pty prebuilds), and TypeScript types, source maps
 * and readmes. Licences stay.
 */
export function pruneModules(nm, platform, arch) {
  if (!existsSync(nm)) return;
  let files = 0, bytes = 0;
  const drop = (p) => { try { const st = statSync(p); if (st.isDirectory()) { const n = countTree(p); files += n.files; bytes += n.bytes; } else { files += 1; bytes += st.size; } rmSync(p, { recursive: true, force: true }); } catch { /* gone */ } };
  // Other systems' and architectures' binaries.
  const ort = join(nm, 'onnxruntime-node', 'bin', 'napi-v3');
  if (existsSync(ort)) {
    for (const os of readdirSync(ort)) {
      if (os !== platform) { drop(join(ort, os)); continue; }
      for (const a of readdirSync(join(ort, os))) if (a !== arch) drop(join(ort, os, a));
    }
  }
  const pty = join(nm, 'node-pty', 'prebuilds');
  if (existsSync(pty)) for (const d of readdirSync(pty)) if (d !== `${platform}-${arch}`) drop(join(pty, d));
  // Types, source maps, readmes (licences kept).
  const junk = (name) => /\.(d\.ts|d\.mts|d\.cts|map)$/i.test(name) || (/\.(md|markdown)$/i.test(name) && !/^licen[cs]e/i.test(name));
  const walk = (dir) => {
    let entries; try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile() && junk(e.name)) drop(p);
    }
  };
  walk(nm);
  console.log(`stage.mjs: pruned ${files} files (${(bytes / 1048576).toFixed(0)} MB) from node_modules`);
}

function countTree(dir) {
  let files = 0, bytes = 0;
  const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) walk(p); else { files += 1; try { bytes += statSync(p).size; } catch { /* gone */ } } } };
  try { walk(dir); } catch { /* gone */ }
  return { files, bytes };
}
