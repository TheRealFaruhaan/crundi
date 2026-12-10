#!/usr/bin/env node
/**
 * check-glibc.mjs: no native code in a release may need a newer C library
 * than the oldest Linux Crundi supports (Ubuntu 24.04: glibc 2.39, libstdc++
 * up to GLIBCXX_3.4.33).
 *
 * A native file built on a newer system links against that system's glibc,
 * and then does not load on an older one. 1.21.8-dev.11 shipped a node-pty
 * built on Ubuntu 26.04 (GLIBC_2.42): it would not load on 24.04, so no
 * terminal and no shell opened. The release jobs run this on what they are
 * about to pack, so a changed runner fails the build, not the servers.
 *
 *   node scripts/check-glibc.mjs [--max 2.39] [--max-glibcxx 3.4.33] <path>...
 *
 * A folder is searched for ELF files built for this machine's CPU (every
 * .node, .so and program in it; Windows, macOS and other CPUs' files are left
 * alone, and a musl build names no glibc version so it passes). A file given
 * by name is always judged. Exits 1, naming each file and the highest version
 * it needs, when one is above the limit; 2 when it could not check at all.
 */
import { closeSync, existsSync, openSync, readSync, readdirSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const MAX_GLIBC = '2.39';
export const MAX_GLIBCXX = '3.4.33';

// e_machine of the ELF files this machine runs.
const ELF_MACHINE = { x64: 62, arm64: 183 };

/** Is `a` a higher version than `b`? Both dotted numbers. */
export function versionAbove(a, b) {
  const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  }
  return false;
}

/**
 * The highest GLIBC_ and GLIBCXX_ versions a file asks for, from the text of
 * `objdump -T`. Only what it needs from elsewhere counts (the *UND* rows): a
 * library also lists the versions it defines itself.
 */
export function neededVersions(objdumpText) {
  const top = { glibc: '', glibcxx: '' };
  for (const line of String(objdumpText).split('\n')) {
    if (!line.includes('*UND*')) continue;
    for (const m of line.matchAll(/\b(GLIBCXX|GLIBC)_(\d+(?:\.\d+)*)\b/g)) {
      const key = m[1] === 'GLIBC' ? 'glibc' : 'glibcxx';
      if (!top[key] || versionAbove(m[2], top[key])) top[key] = m[2];
    }
  }
  return top;
}

/** What is wrong with a file's needs, as a list of sentences (empty: fine). */
export function judge(needs, { max = MAX_GLIBC, maxGlibcxx = MAX_GLIBCXX } = {}) {
  const over = [];
  if (needs.glibc && versionAbove(needs.glibc, max)) over.push(`needs GLIBC_${needs.glibc} (limit ${max})`);
  if (needs.glibcxx && versionAbove(needs.glibcxx, maxGlibcxx)) over.push(`needs GLIBCXX_${needs.glibcxx} (limit ${maxGlibcxx})`);
  return over;
}

/** True for an ELF file built for this machine's CPU. */
export function isNativeElf(file, arch = process.arch) {
  let fd;
  try {
    fd = openSync(file, 'r');
    const b = Buffer.alloc(20);
    if (readSync(fd, b, 0, 20, 0) < 20) return false;
    if (b[0] !== 0x7f || b[1] !== 0x45 || b[2] !== 0x4c || b[3] !== 0x46) return false;
    const machine = b[5] === 2 ? b.readUInt16BE(18) : b.readUInt16LE(18);
    return machine === ELF_MACHINE[arch];
  } catch {
    return false;
  } finally {
    if (fd !== undefined) try { closeSync(fd); } catch { /* nothing to close */ }
  }
}

/** Every ELF file for this CPU under a folder. Links are not followed. */
export function findElf(dir, out = []) {
  let names = [];
  try { names = readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of names) {
    const p = join(dir, e.name);
    if (e.isDirectory()) findElf(p, out);
    else if (e.isFile() && isNativeElf(p)) out.push(p);
  }
  return out;
}

export function hasObjdump() {
  const r = spawnSync('objdump', ['--version'], { encoding: 'utf8' });
  return !r.error && r.status === 0;
}

/** The versions one file needs, read with objdump. Throws when it cannot be read. */
export function readNeeds(file) {
  const r = spawnSync('objdump', ['-T', file], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (r.error) throw new Error(`objdump could not run: ${r.error.message}`);
  // A program with no dynamic symbols (a static one) is fine: it needs nothing.
  if (r.status !== 0 && !/not a dynamic object|no symbols/i.test(r.stderr + r.stdout)) {
    throw new Error(`objdump failed on ${file}: ${(r.stderr || '').trim().split('\n')[0]}`);
  }
  return neededVersions(r.stdout);
}

/**
 * Check paths (folders and files). Returns { files: [{ file, glibc, glibcxx,
 * over }], bad } where `bad` are the files above a limit.
 */
export function checkPaths(paths, limits = {}) {
  const list = [];
  for (const p of paths) {
    const abs = resolve(p);
    if (!existsSync(abs)) throw new Error(`No such file or folder: ${p}`);
    if (statSync(abs).isDirectory()) findElf(abs, list);
    else list.push(abs);
  }
  const files = [...new Set(list)].map((file) => {
    const needs = readNeeds(file);
    return { file, ...needs, over: judge(needs, limits) };
  });
  return { files, bad: files.filter(f => f.over.length) };
}

function main(argv) {
  const limits = {};
  const paths = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--max') limits.max = argv[++i];
    else if (argv[i] === '--max-glibcxx') limits.maxGlibcxx = argv[++i];
    else paths.push(argv[i]);
  }
  if (!paths.length) {
    console.error('usage: node scripts/check-glibc.mjs [--max 2.39] [--max-glibcxx 3.4.33] <folder or file>...');
    return 2;
  }
  if (!hasObjdump()) { console.error('check-glibc: objdump is not installed, so nothing could be checked'); return 2; }
  let r;
  try { r = checkPaths(paths, limits); } catch (err) { console.error('check-glibc: ' + err.message); return 2; }
  const max = limits.max || MAX_GLIBC, maxx = limits.maxGlibcxx || MAX_GLIBCXX;
  if (!r.files.length) { console.error('check-glibc: found no native files to check in ' + paths.join(', ')); return 2; }
  for (const f of r.bad) console.error(`TOO NEW  ${f.file}: ${f.over.join(', ')}`);
  if (r.bad.length) {
    console.error(`\n${r.bad.length} of ${r.files.length} native file(s) need a newer C library than glibc ${max} / GLIBCXX_${maxx} allows.`);
    console.error('They were built on a newer system than the oldest one Crundi supports and will not load there. Build on ubuntu-24.04.');
    return 1;
  }
  const top = (k) => r.files.reduce((m, f) => (f[k] && (!m || versionAbove(f[k], m)) ? f[k] : m), '');
  console.log(`check-glibc: ${r.files.length} native file(s), highest needed GLIBC_${top('glibc') || 'none'} and GLIBCXX_${top('glibcxx') || 'none'} (limits ${max} and ${maxx})`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exit(main(process.argv.slice(2)));
}
