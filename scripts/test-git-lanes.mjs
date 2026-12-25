#!/usr/bin/env node
// The branch graph's lanes (src/git/lanes.js) against two sets of fixtures:
//   scripts/fixtures/git-graph/  the spec's eight (section 9), written from the
//     real route by gen-git-fixtures.mjs: the rows both clients draw. Each is laid
//     out again from its commits and must give the same lanes; `paged` holds the
//     route's pages, which together have every commit once and joined lanes.
//   scripts/fixtures/git-lanes/  cases made for the layout itself (neighbour
//     colours, lane reuse, criss-cross), with the carry, page by page.
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { layoutLanes, COLORS } from '../src/git/lanes.js';
import { runner } from './git-fixture.mjs';

const { ok, end } = runner('git lanes');
const here = dirname(fileURLToPath(import.meta.url));
const load = (sub) => readdirSync(join(here, 'fixtures', sub)).filter((f) => f.endsWith('.json')).sort().map((f) => ({ f: join(sub, f), ...JSON.parse(readFileSync(join(here, 'fixtures', sub, f), 'utf8')), name: basename(f, '.json') }));
const graphSet = load('git-graph');
const laneSet = load('git-lanes');
const SPEC = ['crossing', 'detached', 'linear', 'many-branches', 'octopus', 'one-merge', 'paged', 'two-roots'];
ok(JSON.stringify(graphSet.map((x) => x.name)) === JSON.stringify(SPEC), 'git-graph holds the spec\'s eight', graphSet.map((x) => x.name).join(', '));
ok(laneSet.length >= 8, 'and git-lanes the layout\'s own cases', laneSet.map((x) => x.name).join(', '));
const lanePart = ({ hash, lane, color, width, segs }) => ({ hash, lane, color, width, segs });
const files = [...graphSet, ...laneSet];

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
for (const fx of files) {
  const whole = layoutLanes(fx.commits);
  ok(same(whole.rows, fx.rows.map(lanePart)), `${fx.name}: rows in one go`, JSON.stringify(whole.rows).slice(0, 400));
  if (fx.carry) ok(same(whole.carry, fx.carry), `${fx.name}: the carry at the end`);
  if (fx.pages && Array.isArray(fx.pages[0])) {
    // The route's pages: every commit once, none missing, parents after children, lanes joined across pages.
    const paged = fx.pages.flat();
    const at = new Map(paged.map((r, i) => [r.hash, i]));
    ok(paged.length === fx.rows.length && at.size === paged.length && fx.rows.every((r) => at.has(r.hash)), `${fx.name}: the pages hold every commit once, none missing`, [paged.length, fx.rows.length]);
    ok(paged.every((r, i) => r.parents.every((p) => !at.has(p) || at.get(p) > i)), `${fx.name}: across the pages a commit comes before its parents`);
    let joined = true; let why = '';
    for (let i = 0; i + 1 < paged.length; i++) {
      const below = new Set(paged[i].segs.filter((x) => x.part !== 'in').map((x) => x.to + ':' + x.color));
      const above = new Set(paged[i + 1].segs.filter((x) => x.part !== 'out').map((x) => x.from + ':' + x.color));
      for (const x of below) if (!above.has(x)) { joined = false; why = `row ${i} leaves ${x} that row ${i + 1} does not take`; }
      for (const x of above) if (!below.has(x)) { joined = false; why = `row ${i + 1} takes ${x} that row ${i} did not leave`; }
    }
    ok(joined, `${fx.name}: the lanes join from page to page`, why);
  } else if (fx.pages) {
    let carry; let at = 0; const rows = [];
    for (const n of [...fx.pages, Infinity]) {
      const part = fx.commits.slice(at, at + n);
      if (!part.length) break;
      // The carry goes through JSON, as it does between the server and a cursor.
      const r = layoutLanes(part, carry && JSON.parse(JSON.stringify(carry)));
      rows.push(...r.rows); carry = r.carry; at += part.length;
    }
    ok(same(rows, fx.rows), `${fx.name}: rows page by page (${fx.pages.join(', ')}) are the same`);
  }
  let sane = true; let why = '';
  for (const r of whole.rows) {
    if (!(r.color >= 0 && r.color < COLORS)) { sane = false; why = `${r.hash} colour ${r.color}`; }
    for (const s of r.segs) {
      if (s.from >= r.width || s.to >= r.width) { sane = false; why = `${r.hash} segment outside its width`; }
      if (s.part === 'in' && s.to !== r.lane) { sane = false; why = `${r.hash} an in line not to the dot`; }
      if (s.part === 'out' && s.from !== r.lane) { sane = false; why = `${r.hash} an out line not from the dot`; }
      if (s.part === 'through' && (s.from !== s.to || s.from === r.lane)) { sane = false; why = `${r.hash} a through line that moves or crosses the dot`; }
      if (!(s.color >= 0 && s.color < COLORS)) { sane = false; why = `${r.hash} segment colour ${s.color}`; }
    }
  }
  ok(sane, `${fx.name}: every line stays in its row's width, in and out meet the dot, colours 0 to 7`, why);
}

// Lines continue: what goes out of a row's bottom comes into the next row's top.
for (const fx of files) {
  let good = true; let why = '';
  for (let i = 0; i + 1 < fx.rows.length; i++) {
    const below = new Set(fx.rows[i].segs.filter((s) => s.part !== 'in').map((s) => s.to + ':' + s.color));
    const above = new Set(fx.rows[i + 1].segs.filter((s) => s.part !== 'out').map((s) => s.from + ':' + s.color));
    for (const x of below) if (!above.has(x)) { good = false; why = `row ${i} leaves ${x} that row ${i + 1} does not take`; }
    for (const x of above) if (!below.has(x)) { good = false; why = `row ${i + 1} takes ${x} that row ${i} did not leave`; }
  }
  ok(good, `${fx.name}: every line leaving a row enters the next one, in its colour`, why);
}

// Neighbours: a new lane does not take the colour of a lane beside it (while eight suffice).
{
  const fx = JSON.parse(readFileSync(join(here, 'fixtures', 'git-lanes', 'colours.json'), 'utf8'));
  const first = fx.rows[0];
  const outs = first.segs.filter((s) => s.part === 'out').sort((a, b) => a.to - b.to);
  let good = true;
  for (let i = 1; i < outs.length; i++) if (outs[i].color === outs[i - 1].color) good = false;
  ok(good && outs.length === 10, 'ten lanes from one merge: no two side by side share a colour', outs.map((s) => s.color).join(','));
}

// Pure: lanes.js runs in a browser as it is.
{
  const src = readFileSync(join(here, '..', 'src', 'git', 'lanes.js'), 'utf8');
  ok(!/^\s*import\s/m.test(src) && !/\brequire\(|process\.|Buffer\b/.test(src), 'lanes.js has no imports and nothing of Node');
}
ok(layoutLanes([]).rows.length === 0 && same(layoutLanes([]).carry, { lanes: [], next: 0 }), 'no commits: no rows');
end();
