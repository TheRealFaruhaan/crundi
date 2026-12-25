#!/usr/bin/env node
// Section 9's fixtures: scripts/fixtures/git/ and git-graph/.
//   - every file the spec names is there, and nothing written by hand among them;
//   - they are what the routes answer today (gen-git-fixtures.mjs --check, which
//     builds git-fixture.mjs's repositories in a temporary folder);
//   - Android's copies under android/app/src/test/resources/ are the same, line
//     endings normalised, once they have been copied (the .generated marker that
//     --android writes). Until then the test says loudly which differ, and lists
//     the fields a hand-written client fixture has that the server does not send.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { runner } from './git-fixture.mjs';

const { ok, end } = runner('git fixtures');
const here = dirname(fileURLToPath(import.meta.url));
const FX = join(here, 'fixtures');
const lf = (s) => s.replace(/\r\n/g, '\n');
const names = (d) => (existsSync(d) ? readdirSync(d).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort() : []);

const GRAPH = ['crossing', 'detached', 'linear', 'many-branches', 'octopus', 'one-merge', 'paged', 'two-roots'];
const GIT = ['geometry', 'repos-one', 'repos-several', 'repos-doing', 'repos-error', 'info-mixed', 'info-conflicts',
  'diff-words', 'diff-crlf', 'diff-nonewline', 'diff-binary', 'diff-renamed', 'diff-new', 'diff-submodule', 'diff-truncated',
  'refs', 'stash', 'show-merge', 'compare', 'file-history', 'blame',
  'conflict-text', 'conflict-delete', 'conflict-binary', 'conflict-rebase', 'op-running', 'op-failed', 'words'];

ok(JSON.stringify(names(join(FX, 'git-graph'))) === JSON.stringify(GRAPH), 'git-graph/ holds the spec\'s eight', names(join(FX, 'git-graph')).join(', '));
{
  const have = names(join(FX, 'git'));
  const missing = GIT.filter((n) => !have.includes(n));
  ok(missing.length === 0, 'git/ holds every file section 9 names', missing.join(', '));
}
for (const n of GRAPH) {
  const fx = JSON.parse(readFileSync(join(FX, 'git-graph', n + '.json'), 'utf8'));
  ok(Array.isArray(fx.commits) && Array.isArray(fx.rows) && fx.commits.length === fx.rows.length && fx.rows.length > 0, `git-graph/${n}: { commits, rows }`);
}
{
  const many = JSON.parse(readFileSync(join(FX, 'git-graph', 'many-branches.json'), 'utf8'));
  ok(Math.max(...many.rows.map((r) => r.width)) === 12, 'many-branches is 12 lanes wide');
  const paged = JSON.parse(readFileSync(join(FX, 'git-graph', 'paged.json'), 'utf8'));
  ok(Array.isArray(paged.pages) && paged.pages.length === 3, 'paged has three pages');
  const two = JSON.parse(readFileSync(join(FX, 'git-graph', 'two-roots.json'), 'utf8'));
  ok(two.commits.filter((c) => c.parents.length === 0).length === 2, 'two-roots has two roots');
  const det = JSON.parse(readFileSync(join(FX, 'git-graph', 'detached.json'), 'utf8'));
  ok(det.rows.some((r) => (r.refs || []).some((x) => x.kind === 'head')), 'detached has a head without a branch');
  const repos = JSON.parse(readFileSync(join(FX, 'git', 'repos-several.json'), 'utf8')).repos || [];
  const kinds = repos.map((r) => r.kind);
  ok(kinds.includes('root') && kinds.includes('nested') && kinds.includes('submodule') && repos.some((r) => r.worktrees.length), 'repos-several: nested, a submodule, a linked worktree', kinds.join(', '));
}

// The routes answer them as written.
{
  const r = spawnSync(process.execPath, [join(here, 'gen-git-fixtures.mjs'), '--check'], { encoding: 'utf8', timeout: 240000 });
  ok(r.status === 0, 'they are what the routes answer (gen-git-fixtures.mjs --check)', (r.stdout + r.stderr).trim().split('\n').slice(-12).join('\n  '));
}

// Android's copies.
const ANDROID = join(here, '..', 'android', 'app', 'src', 'test', 'resources');
const pathsOf = (v, p = '', out = new Set()) => {
  if (Array.isArray(v)) { for (const x of v.slice(0, 3)) pathsOf(x, p + '[]', out); return out; }
  if (v && typeof v === 'object') { for (const [k, x] of Object.entries(v)) { out.add(p + '.' + k); pathsOf(x, p + '.' + k, out); } }
  return out;
};
// Paths under a null or an empty list in our answer are not counted: the sample has none there.
const emptyAt = (v, p = '', out = new Set()) => {
  if (v === null || (Array.isArray(v) && !v.length)) { out.add(p); return out; }
  if (Array.isArray(v)) { for (const x of v.slice(0, 3)) emptyAt(x, p + '[]', out); return out; }
  if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) emptyAt(x, p + '.' + k, out);
  return out;
};
const notSent = (hand, ours) => {
  const h = pathsOf(hand); const o = pathsOf(ours); const e = emptyAt(ours);
  const under = (x) => [...e].some((p) => x.startsWith(p + '.') || x.startsWith(p + '['));
  return [...h].filter((x) => !o.has(x) && !under(x));
};
for (const sub of ['git', 'git-graph']) {
  const dir = join(ANDROID, sub);
  if (!existsSync(dir)) { console.log(`SKIP  Android has no ${sub}/ copies yet`); continue; }
  const generated = existsSync(join(ANDROID, 'git', '.generated'));
  const theirs = names(dir);
  const differ = [];
  for (const n of theirs) {
    const mine = join(FX, sub, n + '.json');
    if (!existsSync(mine)) continue;
    if (lf(readFileSync(mine, 'utf8')) !== lf(readFileSync(join(dir, n + '.json'), 'utf8'))) differ.push(n);
  }
  if (generated) {
    const missing = names(join(FX, sub)).filter((n) => !theirs.includes(n) && n !== 'legacy-routes'); // the server's own recording
    ok(differ.length === 0 && missing.length === 0, `Android's ${sub}/ copies are the same`, [...differ, ...missing.map((m) => 'missing ' + m)].join(', '));
  } else {
    console.log(`SKIP  Android's ${sub}/ are hand-written, not copies yet (gen-git-fixtures.mjs --android copies them): ${differ.length} differ${differ.length ? ': ' + differ.join(', ') : ''}`);
  }
}
// What a hand-written client fixture reads that the routes do not send: a report, not a failure.
for (const [who, dir] of [['web', join(FX, 'git-ui')], ['Android', join(ANDROID, 'git')]]) {
  if (!existsSync(dir) || (who === 'Android' && existsSync(join(ANDROID, 'git', '.generated')))) continue;
  for (const n of names(dir)) {
    const mine = join(FX, 'git', n + '.json');
    if (!existsSync(mine) || n === 'geometry') continue;
    const extra = notSent(JSON.parse(readFileSync(join(dir, n + '.json'), 'utf8')), JSON.parse(readFileSync(mine, 'utf8')));
    if (extra.length) console.log(`NOTE  ${who} ${n}: fields the server does not send: ${extra.slice(0, 10).join(' ')}${extra.length > 10 ? ` and ${extra.length - 10} more` : ''}`);
  }
}
end();
