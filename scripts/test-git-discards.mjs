#!/usr/bin/env node
// Every git act that throws work away names each file it destroys, or refuses (UAT 7b: F3, F7, F184, F185).
// Random throwaway repositories (a fixed seed; GIT_DISCARDS_SEED and GIT_DISCARDS_N change it): files, folders and
// ignored files in each other's way, own edits staged, not staged and untracked, a merge, rebase, cherry-pick or stash
// stopped on conflicts. What the person wrote carries a mark of its own: a mark that was in the folder or the index
// before the act and is nowhere after it (folder, index, history, stashes) must be of a file the question named.
import { mkdirSync, writeFileSync, readFileSync, readdirSync, lstatSync, rmSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { sandbox, runner } from './git-fixture.mjs';

const { ok, end } = runner('git discards name what they destroy');
const sb = sandbox('git-discards');
let seed = Number(process.env.GIT_DISCARDS_SEED || 7);
const N = Number(process.env.GIT_DISCARDS_N || 12);
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const POOL = ['a.txt', 'b.txt', 'd', 'd/x.txt', 'd/y.txt', 'e/f', 'e/f/g.txt', 'k.ig', 'n.txt'];
let n = 0;

const quiet = (dir, ...a) => { try { return String(sb.sh(dir, ...a)); } catch { return null; } };
/** Write a file, taking away what stands in its way (when `force`: the branch's author did). */
function put(dir, f, text, force) {
  const p = join(dir, f), up = dirname(p);
  if (up !== dir && existsSync(up) && lstatSync(up).isFile()) { if (!force) return false; rmSync(up); }
  if (existsSync(p) && lstatSync(p).isDirectory()) { if (!force) return false; rmSync(p, { recursive: true }); }
  mkdirSync(up, { recursive: true });
  writeFileSync(p, text);
  return true;
}
function commitSome(dir, who, k) {
  for (let i = 0; i < k; i++) {
    const f = pick(POOL);
    if (rnd() < 0.2) { try { rmSync(join(dir, f), { recursive: true, force: true }); } catch { /* its folder is a file now */ } }
    else put(dir, f, `top\n${who} ${++n}\nend\n`, true);
  }
  quiet(dir, 'add', '-A', '-f', '--', ...readdirSync(dir).filter((x) => x !== '.git' && x !== '.gitignore'));
  quiet(dir, 'add', '-A');
  quiet(dir, 'commit', '-q', '--allow-empty', '-m', `${who} ${++n}`);
}
const files = (dir, under = '') => readdirSync(join(dir, under), { withFileTypes: true }).flatMap((e) => (under === '' && e.name === '.git' ? [] : e.isDirectory() ? files(dir, under + e.name + '/') : [under + e.name]));
/** mark -> the paths it is in, in the folder and in the index. */
function marks(dir) {
  const m = new Map();
  const add = (f, t) => { for (const x of String(t).match(/mine-\d+/g) || []) { if (!m.has(x)) m.set(x, new Set()); m.get(x).add(f); } };
  for (const f of files(dir)) add(f, readFileSync(join(dir, f), 'utf8'));
  for (const l of (quiet(dir, 'ls-files', '-s', '-z') || '').split('\0').filter(Boolean)) add(l.slice(l.indexOf('\t') + 1), quiet(dir, 'cat-file', 'blob', l.split(' ')[1]) || '');
  return m;
}
const kept = (dir) => new Set((quiet(dir, 'log', '-p', '--all', '--format=', '-m', '-U0') || '').match(/mine-\d+/g) || []);
/** The person's own work. */
function own(dir) {
  for (let i = 0; i < 4; i++) {
    const f = pick(POOL), t = `mine-${++n}`;
    if (!put(dir, f, `top\n${t}\nend\n`, false)) continue;
    if (rnd() < 0.35) quiet(dir, 'add', '-f', '--', f);
  }
}

const cases = [];
for (let i = 0; i < N; i++) {
  const dir = sb.repo('r' + i);
  sb.change(dir, { '.gitignore': '*.ig\n', 'a.txt': 'top\nbase\nend\n', 'b.txt': 'top\nbase\nend\n' }, 'Base');
  commitSome(dir, 'base', 3);
  quiet(dir, 'checkout', '-q', '-b', 'other');
  commitSome(dir, 'other', 3); commitSome(dir, 'other', 2);
  quiet(dir, 'checkout', '-q', '-f', 'main');
  quiet(dir, 'clean', '-qfdx');
  commitSome(dir, 'main', 2);
  const state = pick(['clean', 'clean', 'merge', 'rebase', 'pick', 'stash']);
  cases.push({ i, dir, state, before: rnd() < 0.5 });
}

const h = join(sb.root, 'h'), data = join(h, 'data');
mkdirSync(data, { recursive: true });
for (const k of Object.keys(process.env)) if (/^(TELEGRAM|CLOUDFLARE|CF_|CRUNDI_)/.test(k)) delete process.env[k];
Object.assign(process.env, { HOME: h, USERPROFILE: h, FACTORY_WORKTREES_DIR: join(h, 'fw'), COLLAB_WORKTREES_DIR: join(h, 'cw'), DATA_DIR: data, DOTENV_PATH: join(data, '.env'), PROJECTS_DIR: join(sb.root, 'no-projects-here'), HOMEPOOL_DISABLE: '1', DISABLE_TUNNEL: '1' });
writeFileSync(process.env.DOTENV_PATH, '');
writeFileSync(join(data, 'projects.json'), JSON.stringify(Object.fromEntries(cases.map((c) => ['r' + c.i, { path: c.dir, name: 'r' + c.i }]))));
const { config } = await import('../src/config.js');
Object.assign(config, { tlsMode: 'off', webPort: 0, webHost: '127.0.0.1' });
const { createWebApp } = await import('../src/webapp.js');
const app = createWebApp({ config, claudeTerminals: null, claudeUi: null, bot: null, mcpDispatch: async () => ({}), serverLogs: [], onServerLog: () => {}, getChatId: () => null, setChatId: () => {} });
await app.start(0);
let token = '';
const call = async (method, path, body) => (await fetch('http://127.0.0.1:' + app.getPort() + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body && JSON.stringify(body) })).json();
const s = await call('POST', '/api/auth/setup', { method: 'password', password: 'git-discards-test' });
token = s.token || s.accessToken;
const wait = async (r) => { for (let i = 0; i < 400 && r?.ok && r.op?.state === 'running'; i++) { await new Promise((x) => setTimeout(x, 40)); r = await call('GET', '/api/git/op?id=' + r.op.id); } return r; };
const go = (project, body) => call('POST', '/api/git/do', { project, ...body }).then(wait);

const tally = { asked: 0, done: 0, refused: 0, lost: 0 }, bad = [];
/** One act, answered Yes: what it destroys must be in its question. */
async function check(c, body) {
  const project = 'r' + c.i, was = marks(c.dir);
  let r = await go(project, body), named = new Set(), asked = false;
  if (r.code === 'confirm' && r.preview) {
    asked = true; tally.asked++;
    for (const f of r.preview.files || []) named.add(typeof f === 'string' ? f : f.file);
    r = await go(project, { ...body, token: r.preview.token });
  }
  const fine = r.ok !== false && r.op?.state !== 'failed';
  tally[fine ? 'done' : 'refused']++;
  const now = marks(c.dir), safe = kept(c.dir);
  for (const [m, at] of was) {
    if (now.has(m) || safe.has(m)) continue;
    tally.lost++;
    if (![...at].some((f) => named.has(f))) bad.push({ repo: c.i, state: c.state, body, asked, fine, code: r.code || r.op?.error?.code, lost: m, at: [...at], named: [...named] });
  }
  return fine;
}

for (const c of cases) {
  const project = 'r' + c.i, d = c.dir;
  if (c.state === 'stash') { put(d, 'a.txt', 'top\nstashed ' + (++n) + '\nend\n', true); put(d, 'n.txt', 'stashed ' + (++n) + '\n', true); quiet(d, 'stash', 'push', '-q', '-u', '-m', 'git-discards ' + c.i); commitSome(d, 'main', 2); put(d, 'a.txt', 'top\nmain ' + (++n) + '\nend\n', true); quiet(d, 'commit', '-qam', 'a again'); }
  if (c.before) own(d);
  if (c.state === 'merge') await go(project, { act: 'merge', ref: 'other' });
  if (c.state === 'rebase') await go(project, { act: 'rebase', onto: 'other' });
  if (c.state === 'pick') await go(project, { act: 'cherry-pick', hashes: [String(quiet(d, 'rev-parse', 'other')).trim()] });
  if (c.state === 'stash') await go(project, { act: 'stash-pop', hash: String(quiet(d, 'rev-parse', 'stash@{0}')).trim() });
  if (!c.before || rnd() < 0.5) own(d);
  const under = (await call('GET', '/api/git/repos?project=' + project)).repos?.[0]?.doing;
  if (c.state !== 'clean') { if (rnd() < 0.4) await check(c, { act: 'skip' }); await check(c, { act: 'abort' }); }
  if (under && c.state !== 'clean') own(d);
  await check(c, pick([{ act: 'checkout', ref: 'other', changes: 'discard' }, { act: 'checkout', ref: 'other', changes: 'stash' }, { act: 'reset', mode: 'hard', hash: String(quiet(d, 'rev-parse', 'other')).trim() }]));
  own(d);
  const changed = [...new Set((quiet(d, 'status', '--porcelain', '-z', '-uall') || '').split('\0').filter((x) => /^.. /.test(x)).map((x) => x.slice(3)))];
  await check(c, changed.length && rnd() < 0.5 ? { act: 'discard', files: [pick(changed)] } : { act: 'discard', all: true });
}
for (const b of bad.slice(0, 10)) console.log('       ' + JSON.stringify(b));
ok(tally.asked > N && tally.lost > N / 2, `the acts really ran and really discarded: ${JSON.stringify(tally)}`);
ok(!bad.length, `nothing the person wrote was destroyed without its file being named (${bad.length} were)`);
await app.stop?.();
sb.done();
process.exit(end() || process.exitCode || 0);
