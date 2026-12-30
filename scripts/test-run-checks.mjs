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

// The two halves the release's Windows jobs run: together every step, once; the Chrome half read from the tests.
const half = (flag) => spawnSync(process.execPath, [join(root, 'scripts', 'run-checks.mjs'), flag], { cwd: root, encoding: 'utf8' });
const chrome = (half('--list-chrome').stdout || '').split(/\r?\n/).filter(Boolean);
ok(chrome.includes('node --no-warnings scripts/test-tabs-ui.mjs') && chrome.includes('node scripts/test-browser-stop.mjs') && chrome.includes('node scripts/test-kanban-ui.mjs'), 'the steps that drive a real Chrome are found in the tests themselves', chrome.join(' | '));
ok(!chrome.includes('node scripts/check-syntax.mjs') && !chrome.includes('node scripts/test-browser-pointer.mjs') && !chrome.includes('node scripts/test-dev-ports.mjs'), 'and not those that only import a helper of it, or turn it off for a server they start', chrome.join(' | '));
ok(chrome.length > 10 && chrome.length < steps.length / 2 && chrome.every((c) => steps.includes(c)), 'they are steps of check:steps, a small part of them', chrome.length);
const dry = (flag) => spawnSync(process.execPath, [join(root, 'scripts', 'run-checks.mjs'), '--steps', 'node scripts/test-tabs-ui.mjs && node -e "console.log(1)"', flag], { cwd: root, encoding: 'utf8' });
const rest = dry('--no-chrome');
ok(rest.status === 0 && /1 of 2 steps \(all but/.test(rest.stdout) && /all 1 steps passed/.test(rest.stdout), '--no-chrome runs the others alone', rest.stdout);

// --match and --skip: a half split again (release.yml runs test-tabs-ui apart from the other Chrome steps). Together they are all of it.
const two = 'node -e "console.log(process.env.CRUNDI_CHROME_MOTION)" && node -e "2+2"';
const part = (...f) => spawnSync(process.execPath, [join(root, 'scripts', 'run-checks.mjs'), '--steps', two, ...f], { cwd: root, encoding: 'utf8' });
const only = part('--match', '2+2'), not = part('--skip', '2+2'), none = part('--match', 'nothing-has-this');
ok(only.status === 0 && /1\/1 passed in \d+s: node -e "2\+2"/.test(only.stdout), '--match runs only the steps that have the text', only.stdout);
ok(not.status === 0 && /all 1 steps passed/.test(not.stdout) && !/2\+2/.test(not.stdout), '--skip runs all but them', not.stdout);
ok(none.status === 1 && /no steps left/.test(none.stderr), 'a text no step has is a failure, not a green nothing', none.stdout + none.stderr);
ok(/^1\r?$/m.test(not.stdout), 'every step runs with motion on, whatever the machine asks for (CRUNDI_CHROME_MOTION)', not.stdout);
const yml = readFileSync(join(root, '.github', 'workflows', 'release.yml'), 'utf8');
ok(/--match test-tabs-ui\.mjs/.test(yml) && /--skip test-tabs-ui\.mjs/.test(yml), 'release.yml splits the Chrome steps on the same text, so none is left out');

console.log(failed ? `\n${failed} FAILED` : '\nAll passed');
process.exit(failed ? 1 : 0);
