#!/usr/bin/env node
/**
 * test-check-glibc.mjs: the release's glibc check (scripts/check-glibc.mjs).
 *
 * 1.21.8-dev.11's Linux tarball was built on a runner that had moved to a
 * newer Ubuntu; its node-pty needed GLIBC_2.42 and would not load on 24.04
 * (glibc 2.39). The check must pass what 24.04 can load and fail, by name,
 * what it cannot.
 *
 * Run: node scripts/test-check-glibc.mjs
 */
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPaths, hasObjdump, isNativeElf, judge, neededVersions, versionAbove, MAX_GLIBC, MAX_GLIBCXX } from './check-glibc.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let failed = 0;
const ok = (c, l, extra = '') => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (c || !extra ? '' : ' -> ' + extra)); if (!c) failed++; };

// What `objdump -T` prints for a node-pty built on Ubuntu 24.04.
const BUILT_ON_2404 = `
pty.node:     file format elf64-x86-64

DYNAMIC SYMBOL TABLE:
0000000000000000      DF *UND*	0000000000000000 (GLIBCXX_3.4) _Znam
0000000000000000      DF *UND*	0000000000000000 (GLIBC_2.2.5) __errno_location
0000000000000000      D  *UND*	0000000000000000  Base        napi_create_object
0000000000000000      DF *UND*	0000000000000000 (GLIBC_2.34) pthread_create
0000000000000000      DF *UND*	0000000000000000 (GLIBC_2.38) __isoc23_strtol
0000000000000000      DF *UND*	0000000000000000 (GLIBC_2.39) pidfd_spawn
0000000000000000      DF *UND*	0000000000000000 (GLIBCXX_3.4.32) _ZSt21ios_base_library_initv
0000000000000000  w   D  *UND*	0000000000000000  Base        __gmon_start__
0000000000004a10 g    DF .text	0000000000000123  Base        napi_register_module_v1
`;
// The same file from a runner on Ubuntu 26.04: the one that shipped.
const BUILT_ON_2604 = BUILT_ON_2404
  + '0000000000000000      DF *UND*	0000000000000000 (GLIBC_2.42) __inet_pton_chk\n'
  + '0000000000000000      DF *UND*	0000000000000000 (GLIBC_2.9) pipe2\n';
// A library also lists the versions it DEFINES; those are not needs.
const DEFINES_NEWER = `
0000000000000000      DF *UND*	0000000000000000 (GLIBC_2.17) clock_gettime
00000000000a1b20 g    DF .text	0000000000000042  GLIBC_2.42  some_new_call
00000000000b0000 g    DO .data	0000000000000008  GLIBCXX_3.4.40 _ZSomething
0000000000000000      DO *UND*	0000000000000000 (GLIBC_PRIVATE) __libc_private
`;

ok(versionAbove('2.42', '2.39') && !versionAbove('2.39', '2.39') && !versionAbove('2.9', '2.39'), 'versions compare as numbers: 2.42 is above 2.39, 2.9 is not');
ok(versionAbove('3.4.34', '3.4.33') && !versionAbove('3.4', '3.4.33'), 'three-part versions compare too');
ok(MAX_GLIBC === '2.39' && MAX_GLIBCXX === '3.4.33', 'the limits are Ubuntu 24.04\'s: glibc 2.39 and GLIBCXX_3.4.33');

const good = neededVersions(BUILT_ON_2404);
ok(good.glibc === '2.39' && good.glibcxx === '3.4.32', 'the highest version a file needs is read from objdump', JSON.stringify(good));
ok(judge(good).length === 0, 'a file that needs glibc 2.39 passes');

const bad = neededVersions(BUILT_ON_2604);
ok(bad.glibc === '2.42', 'a build from a newer runner is seen to need 2.42 (not 2.9, which sorts after it as text)', JSON.stringify(bad));
ok(judge(bad).length === 1 && /GLIBC_2\.42/.test(judge(bad)[0]) && /2\.39/.test(judge(bad)[0]), 'and fails, saying which version and the limit', judge(bad).join('; '));
ok(judge({ glibc: '2.34', glibcxx: '3.4.34' }).some(s => /GLIBCXX_3\.4\.34/.test(s)), 'a libstdc++ newer than 24.04\'s fails as well');
ok(judge(bad, { max: '2.42' }).length === 0, 'the limit can be raised on purpose');

const lib = neededVersions(DEFINES_NEWER);
ok(lib.glibc === '2.17' && lib.glibcxx === '', 'versions a library defines, and GLIBC_PRIVATE, are not counted as needs', JSON.stringify(lib));
const none = neededVersions('DYNAMIC SYMBOL TABLE:\nno symbols\n');
ok(none.glibc === '' && judge(none).length === 0, 'a file that names no glibc version (static, or musl) passes');

// Which files are judged: ELF for this CPU only.
const tmp = mkdtempSync(join(tmpdir(), 'crundi-glibc-'));
try {
  const elf = (machine) => { const b = Buffer.alloc(64); b.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1]); b.writeUInt16LE(machine, 18); return b; };
  writeFileSync(join(tmp, 'x64.node'), elf(62));
  writeFileSync(join(tmp, 'arm64.node'), elf(183));
  writeFileSync(join(tmp, 'win.node'), Buffer.from('MZ' + 'x'.repeat(62)));
  writeFileSync(join(tmp, 'tiny'), Buffer.from('hi'));
  ok(isNativeElf(join(tmp, 'x64.node'), 'x64') && !isNativeElf(join(tmp, 'arm64.node'), 'x64'), 'an x64 build judges x64 files and leaves arm64 ones alone');
  ok(isNativeElf(join(tmp, 'arm64.node'), 'arm64'), 'and an arm64 build would judge its own');
  ok(!isNativeElf(join(tmp, 'win.node'), 'x64') && !isNativeElf(join(tmp, 'tiny'), 'x64') && !isNativeElf(join(tmp, 'missing'), 'x64'),
    'Windows binaries, short files and missing ones are not ELF');
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

// The real thing, where there is one: this checkout's own node-pty.
const pty = join(root, 'node_modules', 'node-pty', 'build', 'Release', 'pty.node');
const cli = join(root, 'scripts', 'check-glibc.mjs');
if (process.platform !== 'linux') {
  console.log('SKIP  the run against a real file needs Linux');
} else if (!hasObjdump()) {
  console.log('SKIP  objdump is not installed here');
} else if (!existsSync(pty)) {
  console.log('SKIP  no built node-pty in this checkout');
} else {
  const r = checkPaths([pty]);
  ok(r.files.length === 1 && /^\d+\.\d+/.test(r.files[0].glibc), 'objdump reads the versions this checkout\'s pty.node needs', JSON.stringify(r.files[0]));
  // Built on this machine, so it cannot need more than this machine has; a
  // limit below what it needs must fail it, and name it.
  const low = spawnSync(process.execPath, [cli, '--max', '2.1', pty], { encoding: 'utf8' });
  ok(low.status === 1 && low.stderr.includes(pty) && /GLIBC_\d/.test(low.stderr), 'the command fails and names the file when the limit is below what it needs', low.stderr.trim());
  const high = spawnSync(process.execPath, [cli, '--max', '99.0', '--max-glibcxx', '99.0', dirname(pty)], { encoding: 'utf8' });
  ok(high.status === 0 && /1 native file/.test(high.stdout), 'and passes a folder whose files are within the limit', (high.stderr || high.stdout).trim());
  const gone = spawnSync(process.execPath, [cli, join(root, 'no-such-folder')], { encoding: 'utf8' });
  ok(gone.status === 2, 'a path that is not there is an error, not a pass');
  const empty = spawnSync(process.execPath, [cli, join(root, 'docs')], { encoding: 'utf8' });
  ok(empty.status === 2, 'a folder with nothing to check is an error too: a wrong path must not look like a clean release');
}

console.log(failed ? `\n${failed} glibc check(s) failed` : '\nAll glibc checks passed');
process.exit(failed ? 1 : 0);
