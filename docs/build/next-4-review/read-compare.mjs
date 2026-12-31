#!/usr/bin/env node
/**
 * Step 7 (B): the new reading code (statusMany through git for-each-repo, aheadBehind through one for-each-ref)
 * against the old way. Two servers on the same seed: <new> with this PC's git, <old-git> with a git that says it is
 * 2.29 (no for-each-repo, no %(ahead-behind:)), so it reads one status and one rev-list each, as before. Every row
 * of every project must say the same: changes, ahead, behind, against, head, branch, state, error. Then the rv7
 * cases (step7-craft.sh) against a plain git status and rev-list of their own, and how many gits each read ran.
 *
 *   node read-compare.mjs --new 4851 --old-git 4855 --seed /tmp/rv7-pair/seed-new [--log-new <git log>] [--log-old <git log>]
 */
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const a = process.argv.slice(2);
const opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const NEW = opt('new', '4851'), OLD = opt('old-git', '4855'), SEED = opt('seed', '/tmp/rv7-pair/seed-new');
const LOGN = opt('log-new', '/tmp/rv7-pair/run/new.git.log'), LOGO = opt('log-old', '/tmp/rv7-pair/run/oldgit.git.log');
const KEY = readFileSync(join(SEED, 'data', '.api-key'), 'utf8').trim();
const tok = {};
async function get(port, path) {
  if (!tok[port]) tok[port] = (await (await fetch(`http://127.0.0.1:${port}/api/auth/local`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: KEY }) })).json()).token;
  const t0 = Date.now();
  const r = await fetch(`http://127.0.0.1:${port}${path}`, { headers: { authorization: `Bearer ${tok[port]}` } });
  return { ms: Date.now() - t0, body: await r.json() };
}
const lines = (f) => (existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean).length : 0);
let fails = 0;
const check = (what, ok, detail = '') => { if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${what}${detail ? `: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); };
const F = ['state', 'branch', 'head', 'changes', 'ahead', 'behind', 'against', 'locked'];

const projects = (await get(NEW, '/api/projects')).body;
const plist = (Array.isArray(projects) ? projects : projects.projects).filter((p) => p.worktrees > 0).map((p) => p.alias);
let rows = 0, diffs = [];
for (const p of plist) {
  const g0 = lines(LOGN), o0 = lines(LOGO);
  const n = await get(NEW, `/api/worktrees?project=${encodeURIComponent(p)}`);
  const gN = lines(LOGN) - g0;
  const o = await get(OLD, `/api/worktrees?project=${encodeURIComponent(p)}`);
  const gO = lines(LOGO) - o0;
  const byO = new Map((o.body.worktrees || []).map((w) => [w.alias, w]));
  for (const w of n.body.worktrees || []) {
    rows++;
    const v = byO.get(w.alias);
    if (!v) { diffs.push({ p, alias: w.alias, missing: 'old-git' }); continue; }
    const d = F.filter((k) => JSON.stringify(w[k] ?? null) !== JSON.stringify(v[k] ?? null)).map((k) => `${k} ${JSON.stringify(w[k])}≠${JSON.stringify(v[k])}`);
    if (!!w.error !== !!v.error) d.push(`error ${!!w.error}≠${!!v.error}`);
    if (d.length) diffs.push({ p, alias: w.alias, d });
  }
  if ((n.body.worktrees || []).length !== (o.body.worktrees || []).length) diffs.push({ p, count: [(n.body.worktrees || []).length, (o.body.worktrees || []).length] });
  if (p === 'trees' || p === 'trees-many') console.log(`      ${p}: ${(n.body.worktrees || []).length} rows; batched ${n.ms} ms, ${gN} gits; one by one ${o.ms} ms, ${gO} gits`);
}
check(`every row of ${plist.length} projects (${rows} rows) reads the same batched and one by one`, diffs.length === 0, diffs.slice(0, 12));

// The rv7 cases against git itself.
const H = join(SEED, 'trees', 'hand');
const L = (await get(NEW, '/api/worktrees?project=trees')).body.worktrees;
const row = (n) => L.find((w) => w.dir && w.dir.endsWith(`/${n}`));
const G = (dir, ...args) => { try { return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; } };
const plainChanges = (dir) => { const s = G(dir, 'status', '--porcelain=v2', '-z', '--untracked-files=normal'); if (s == null) return null; let n = 0; const e = s.split('\0'); for (let i = 0; i < e.length; i++) { if (!e[i]) continue; if (e[i].startsWith('2 ')) i++; n++; } return n; };
for (const n of ['rv7-names', 'rv7-rename', 'rv7-conflict', 'rv7-sub', 'rv7-locked', 'rv7-unread', 'rv7-ilock']) {
  const r = row(n), want = plainChanges(join(H, n));
  check(`${n}: changes as a plain git status counts them`, r && r.changes === want && !r.error, { got: r && r.changes, want, error: r && r.error });
}
const rl = (dir, range) => { const s = G(dir, 'rev-list', '--left-right', '--count', range); const m = s && /^(\d+)\s+(\d+)/.exec(s.trim()); return m ? { behind: +m[1], ahead: +m[2] } : null; };
for (const [n, want] of [
  ['rv7-uplocal', { against: 'dev', ...rl(join(H, 'rv7-uplocal'), 'dev...HEAD') }],
  ['rv7-upremote', { against: 'origin/rv7/upremote', ...rl(join(H, 'rv7-upremote'), 'origin/rv7/upremote...HEAD') }],
  ['rv7-upgone', { against: 'origin/rv7/upgone', ahead: null, behind: null }],
  ['rv7-noup', { against: 'dev', ...rl(join(H, 'rv7-noup'), 'refs/heads/dev...HEAD') }],
  ['rv7-detached', { against: 'dev', ...rl(join(H, 'rv7-detached'), 'refs/heads/dev...HEAD') }],
]) {
  const r = row(n);
  check(`${n}: against, ahead and behind as rev-list says`, r && r.against === want.against && r.ahead === want.ahead && r.behind === want.behind, { got: r && { against: r.against, ahead: r.ahead, behind: r.behind }, want });
}
const br = row('rv7-broken');
check('rv7-broken: one git cannot read says error, the list is answered', !!(br && br.error), br && br.error);
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
