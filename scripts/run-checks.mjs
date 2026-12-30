#!/usr/bin/env node
/**
 * run-checks.mjs — what `npm run check` runs: every step of package.json's "check:steps"
 * (commands joined by " && ", in order), each one run even when an earlier one failed, then
 * one list of every step that failed. Exits 1 when any failed, so it is still one command
 * that is green or not; a failure no longer hides the ones after it (UAT 7a WC-33).
 *
 *   node scripts/run-checks.mjs                  every step of check:steps
 *   node scripts/run-checks.mjs --steps "a && b" these steps instead (its own test)
 *   node scripts/run-checks.mjs --only-chrome    only the steps that drive a real Chrome
 *   node scripts/run-checks.mjs --no-chrome      all the others
 *   node scripts/run-checks.mjs --list-chrome    print the first list, run nothing
 *   --match <text> / --skip <text>               of those, only / all but the steps whose command has it
 *
 * Which steps drive a real Chrome is read from the tests themselves, never kept as a list: a step
 * does when its script asks src/browser-headless.js whether there is one (isSupported() or
 * findChrome()), which is also how it decides to SKIP without one. The release's Windows check runs
 * the two halves as two jobs (.github/workflows/release.yml), so the long one cannot hold up the other.
 *
 * `npm run check:steps` still runs the chain the old way, stopping at the first failure.
 */

import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const at = process.argv.indexOf('--steps');
const chain = at > 0 ? String(process.argv[at + 1] || '')
  : (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).scripts || {})['check:steps'] || '';
const all = chain.split(' && ').map((s) => s.trim()).filter(Boolean);
if (!all.length) { console.error('run-checks: no steps (package.json scripts["check:steps"] is empty)'); process.exit(1); }

/** Does this step drive a real Chrome? Its scripts (the paths in the command) are read for the question they ask. */
export function drivesChrome(cmd) {
  for (const rel of cmd.match(/[\w./-]+\.m?js\b/g) || []) {
    const file = join(root, rel);
    if (!existsSync(file)) continue;
    const src = readFileSync(file, 'utf8');
    if (/browser-headless\.js/.test(src) && /\b(isSupported|findChrome)\s*\(/.test(src)) return true;
  }
  return false;
}

const half = process.argv.includes('--only-chrome') ? 'chrome' : process.argv.includes('--no-chrome') ? 'rest' : '';
const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? String(process.argv[i + 1] || '') : ''; };
const match = arg('--match'), skip = arg('--skip');
const steps = (half === 'chrome' ? all.filter(drivesChrome) : half === 'rest' ? all.filter((c) => !drivesChrome(c)) : all)
  .filter((c) => (!match || c.includes(match)) && (!skip || !c.includes(skip)));
if (process.argv.includes('--list-chrome')) { for (const c of all.filter(drivesChrome)) console.log(c); process.exit(0); }
if (!steps.length) { console.error(`run-checks: no steps left (${half === 'chrome' ? '--only-chrome' : half ? '--no-chrome' : 'all'}${match ? ', --match ' + match : ''}${skip ? ', --skip ' + skip : ''})`); process.exit(1); }
if (half) console.log(`[run-checks] ${steps.length} of ${all.length} steps (${half === 'chrome' ? 'those that drive a real Chrome' : 'all but those that drive a real Chrome'}${match ? ', only ' + match : ''}${skip ? ', not ' + skip : ''})`);

const failed = [];
const t0 = Date.now();
for (const [i, cmd] of steps.entries()) {
  const t = Date.now();
  const r = spawnSync(cmd, { cwd: root, shell: true, stdio: 'inherit', env: { ...process.env, CRUNDI_CHROME_MOTION: '1' } });
  const code = r.status === null ? (r.signal || 'killed') : r.status;
  console.log(`[run-checks] ${i + 1}/${steps.length} ${code === 0 ? 'passed' : 'FAILED'} in ${Math.round((Date.now() - t) / 1000)}s: ${cmd}`);
  if (code !== 0) {
    failed.push({ n: i + 1, cmd, code, s: Math.round((Date.now() - t) / 1000) });
    console.log(`\n[run-checks] FAILED (${code}): ${cmd}\n`);
  }
}
const took = Math.round((Date.now() - t0) / 1000);
if (failed.length) {
  console.log(`\n[run-checks] ${failed.length} of ${steps.length} steps failed (${took}s):`);
  for (const f of failed) console.log(`  ${f.n}. ${f.cmd}  (exit ${f.code}, ${f.s}s)`);
  process.exit(1);
}
console.log(`\n[run-checks] all ${steps.length} steps passed (${took}s)`);
