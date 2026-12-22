#!/usr/bin/env node
/**
 * run-checks.mjs — what `npm run check` runs: every step of package.json's "check:steps"
 * (commands joined by " && ", in order), each one run even when an earlier one failed, then
 * one list of every step that failed. Exits 1 when any failed, so it is still one command
 * that is green or not; a failure no longer hides the ones after it (UAT 7a WC-33).
 *
 *   node scripts/run-checks.mjs                  every step of check:steps
 *   node scripts/run-checks.mjs --steps "a && b" these steps instead (its own test)
 *
 * `npm run check:steps` still runs the chain the old way, stopping at the first failure.
 */

import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const at = process.argv.indexOf('--steps');
const chain = at > 0 ? String(process.argv[at + 1] || '')
  : (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).scripts || {})['check:steps'] || '';
const steps = chain.split(' && ').map((s) => s.trim()).filter(Boolean);
if (!steps.length) { console.error('run-checks: no steps (package.json scripts["check:steps"] is empty)'); process.exit(1); }

const failed = [];
const t0 = Date.now();
for (const [i, cmd] of steps.entries()) {
  const t = Date.now();
  const r = spawnSync(cmd, { cwd: root, shell: true, stdio: 'inherit', env: process.env });
  const code = r.status === null ? (r.signal || 'killed') : r.status;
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
