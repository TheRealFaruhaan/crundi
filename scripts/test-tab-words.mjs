/**
 * The words of the Schedule and Homepool tabs, and the design system's dates, as the web says them:
 * scripts/fixtures/{schedule-words,homepool-words,date-text}.json, which the PC client's core tests read too, are what
 * the web's own functions answer now (native-v2/tools/fixtures/gen-*.mjs made them; --check runs them against the file),
 * and none of them says "undefined", "NaN", "null" or leaves a gap where a value is missing.
 */
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let passed = 0, failed = 0;
function ok(cond, name, detail) {
  if (cond) { passed++; console.log('  ok   ' + name); return; }
  failed++;
  console.log('  FAIL ' + name + (detail ? '\n       ' + String(detail).trim().split('\n').join('\n       ') : ''));
}

for (const name of ['schedule-words', 'homepool-words', 'date-text']) {
  const r = spawnSync(process.execPath, [join(root, 'native-v2', 'tools', 'fixtures', `gen-${name}.mjs`), '--check'], { cwd: root, encoding: 'utf8' });
  ok(r.status === 0, `${name}.json is what the web says (else: node native-v2/tools/fixtures/gen-${name}.mjs, and say which rows changed)`, r.stderr || r.error);
  const { cases } = JSON.parse(readFileSync(join(root, 'scripts', 'fixtures', name + '.json'), 'utf8'));
  const words = (x) => (typeof x === 'string' ? [x] : x && typeof x === 'object' ? Object.values(x).flatMap(words) : []);
  const bad = cases.filter((c) => c.expect === null || words(c.expect).some((s) => /\b(undefined|NaN|null|Invalid Date)\b|\[object |^\s|\s$| {2}/.test(s)));
  ok(!bad.length, `${name}: a missing value is never "undefined", "NaN" or a gap`, bad.map((c) => `${c.fn || ''} ${c.name}: ${JSON.stringify(c.expect)}`).join('\n'));
}

console.log(`\ntab words: ${passed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
