#!/usr/bin/env node
/**
 * test-run-checks.mjs — scripts/run-checks.mjs, what `npm run check` runs (UAT 7a WC-33): every step
 * runs even after one fails, every failure is listed at the end, and the exit is 1 when any failed,
 * 0 when all passed. Also that package.json's check is the runner and its steps are the list.
 *
 * Run: node scripts/test-run-checks.mjs
 */

import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let failed = 0;
const ok = (c, l, d) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (c || d === undefined ? '' : ' -> ' + d)); if (!c) failed++; };
const run = (steps) => spawnSync(process.execPath, [join(root, 'scripts', 'run-checks.mjs'), '--steps', steps], { cwd: root, encoding: 'utf8' });

const bad = run('node -e "process.exit(3)" && node -e "console.log(\'middle ran\')" && node -e "process.exit(2)"');
const out = (bad.stdout || '').replace(/\r\n/g, '\n');
ok(bad.status === 1, 'a failing step: the exit is 1', bad.status);
ok(out.includes('middle ran'), 'the steps after a failure still run', out);
ok(/2 of 3 steps failed/.test(out) && /  1\. node -e "process\.exit\(3\)"  \(exit 3/.test(out) && /  3\. node -e "process\.exit\(2\)"  \(exit 2/.test(out), 'every failure is listed at the end, with its exit code', out);

const good = run('node -e "0" && node -e "0"');
ok(good.status === 0 && /all 2 steps passed/.test(good.stdout || ''), 'all passing: the exit is 0', good.status + ' ' + good.stdout);

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const steps = String(pkg.scripts['check:steps'] || '').split(' && ');
ok(pkg.scripts.check === 'node scripts/run-checks.mjs', 'npm run check is the runner (one command)', pkg.scripts.check);
ok(steps[0] === 'node scripts/check-syntax.mjs' && steps.includes('node scripts/test-run-checks.mjs') && steps.length > 100, 'its steps are check:steps, the syntax check first', steps.length);
ok(new Set(steps).size === steps.length, 'no step is listed twice', steps.filter((s, i) => steps.indexOf(s) !== i).join(', '));

console.log(failed ? `\n${failed} FAILED` : '\nAll passed');
process.exit(failed ? 1 : 0);
