#!/usr/bin/env node
/**
 * The web's Dry run says what the server's route says (D5, PB1-6): replays
 * scripts/fixtures/factory-dryrun.json (written by test-factory-view.mjs from
 * src/factory-dryrun.js) through the web's own step
 * (tools/factory-flow/src/dryStep.js) and holds every step to the file: the
 * same refusals, the same log lines, the same people acting next.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { dryStep, dryActors, dryFactory } from '../tools/factory-flow/src/dryStep.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => JSON.parse(readFileSync(join(root, p), 'utf8').replace(/\r\n/g, '\n'));
let failed = 0;
const ok = (c, l, why = '') => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (c || !why ? '' : '\n      ' + why)); if (!c) failed++; };

const fx = read('scripts/fixtures/factory-dryrun.json');
const definition = read(fx.definition);
const { names } = dryFactory(definition);
let run = null, log = [];
fx.steps.forEach((s, i) => {
  const a = s.action;
  let action = a;
  if (a.by) {
    const who = dryActors(run, names).find(x => x.token && (names.get(a.by) === x.name || x.name === a.by));
    action = { ...a, tokenId: who ? who.token.id : '' };
    delete action.by;
  }
  const res = dryStep(definition, run, action, log);
  const what = `step ${i + 1} (${a.type}${a.by ? ' by ' + a.by : ''})`;
  ok(res.ok === s.ok, `${what}: ${s.ok ? 'taken' : 'refused'}, as the route`, res.error || '');
  if (!s.ok) { ok(res.error === s.error, `${what}: the same refusal`, `web: ${res.error}\n      route: ${s.error}`); return; }
  if (!res.ok) return;
  ok(JSON.stringify(res.lines) === JSON.stringify(s.lines), `${what}: the same log lines`, `web: ${JSON.stringify(res.lines)}\n      route: ${JSON.stringify(s.lines)}`);
  const next = dryActors(res.run, names).map(x => x.name + ':' + x.status).join(', ');
  const want = s.needs.map(x => x.name + ':' + x.status).join(', ');
  ok(next === want, `${what}: the same people act next`, `web: ${next}\n      route: ${want}`);
  run = res.run; log = res.log;
});
ok(log.length > 0 && log[0] === 'Started', 'the log keeps the whole walk from Started');

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
