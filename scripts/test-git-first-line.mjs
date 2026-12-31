#!/usr/bin/env node
/**
 * test-git-first-line.mjs — the message of an unclassified git failure (F8 of next-4's review).
 *
 * git often writes what it was doing before why it failed ("Preparing worktree (new branch 'x')", "Author
 * identity unknown", "To <url>"). The message the Git tab shows is the first fatal: or error: line; with none,
 * the first line that is not a hint, as before. Checked on the function and on a real git that fails so.
 *
 * Run: node scripts/test-git-first-line.mjs
 */
import { mkdtempSync, mkdirSync, chmodSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const run = await import(pathToFileURL(join(ROOT, 'src/git/run.js')).href);
let failed = 0;
const ok = (c, name, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + name + (c || extra === undefined ? '' : ' ' + JSON.stringify(extra))); if (!c) failed++; };
const f = run.firstLine;
ok(typeof f === 'function', 'firstLine is exported for this test');

if (typeof f === 'function') {
  const eq = (input, want, name) => { const got = f(input); ok(got === want, name, { got, want }); };
  eq("Preparing worktree (new branch 'nb')\nfatal: could not create leading directories of 'w/.git': Permission denied\n",
    "Could not create leading directories of 'w/.git': Permission denied", 'the fatal: line wins over what git was doing');
  eq('Author identity unknown\n\n*** Please tell me who you are.\nfatal: unable to auto-detect email address\n',
    'Unable to auto-detect email address', 'a banner before the fatal: line is passed over');
  eq('warning: redirecting to https://x/y.git/\nerror: RPC failed; HTTP 500\nfatal: expected flush after ref listing\n',
    'RPC failed; HTTP 500', 'the first of error:/fatal: wins, a warning before it does not');
  eq('hint: something\nfatal: bad thing\n', 'Bad thing', 'hints are still passed over');
  eq('fatal: only this\n', 'Only this', 'a lone fatal: line as before');
  eq('Something odd happened\nand more\n', 'Something odd happened', 'no fatal:/error: line: the first line, as before');
  eq('warning: only a warning\n', 'Only a warning', 'a lone warning: as before');
  eq('hint: a\nhint: b\n', '', 'nothing but hints: empty, so the caller says its own sentence');
  eq('Preparing worktree\r\nFATAL: Windows line ends\r\n', 'Windows line ends', 'CRLF and any case');
  eq('', '', 'empty stderr');
}

// A real git: worktree add into a folder it may not write. Not as root (it may) and not on Windows (no chmod).
if (process.platform !== 'win32' && process.getuid?.() !== 0) {
  const root = mkdtempSync(join(tmpdir(), 'crundi-firstline-'));
  try {
    const repo = join(root, 'r');
    execFileSync('git', ['init', '-q', '-b', 'main', repo]);
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@e', 'commit', '-q', '--allow-empty', '-m', 'x'], { cwd: repo });
    const ro = join(root, 'ro'); mkdirSync(ro); chmodSync(ro, 0o555);
    let e = null;
    try { await run.git(repo, ['worktree', 'add', '-b', 'nb', join(ro, 'w')], { write: true }); } catch (x) { e = x; }
    chmodSync(ro, 0o755);
    ok(e && /Preparing worktree/.test(e.detail || ''), 'git said what it was doing first', e && e.detail);
    ok(e && e.code === 'git' && /^Could not create leading directories/.test(e.message) && !/Preparing/.test(e.message), 'the error the Git tab shows is the fatal: line', e && { code: e.code, message: e.message });
  } finally { try { rmSync(root, { recursive: true, force: true }); } catch {} }
} else console.log('NOTE the real-git case is skipped here (Windows or root)');

console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
