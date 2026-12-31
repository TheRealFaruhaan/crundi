#!/usr/bin/env node
/**
 * test-dev-git-sight.mjs — Crundi's own files stay out of git's sight on a dev Crundi too, and a dev Crundi changes
 * nothing in a real project's .gitignore (review F4, docs/build/next-4.md).
 *
 * Seen in the review: on a dev Crundi (the owner's try) a terminal in a clean worktree left .claude/settings.local.json
 * (Crundi's hooks) as an untracked change, so Remove asked for force and the rail counted a change. writeMcpConfig
 * returns at once on a dev Crundi, and it was the only caller of ensureGitignore.
 *
 * Covers, on a dev Crundi: the hooks file in a worktree, in the main checkout and in a project that is a sub-folder
 * of a repository leaves git status clean; the tracked .gitignore is unchanged and nothing new is created; the names
 * go into the repository's info/exclude once. On an installed one: the main checkout's .gitignore gets the names
 * as before, and a worktree still uses info/exclude. An info/exclude that is a link is left alone.
 *
 * Run: node scripts/test-dev-git-sight.mjs
 */
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const T = mkdtempSync(join(tmpdir(), 'dev-git-sight-'));
process.env.DATA_DIR = join(T, 'data');
process.env.CRUNDI_DATA_DIR = join(T, 'data');
mkdirSync(join(T, 'data'), { recursive: true });
const { writeHooksConfig, ensureGitignore } = await import('../src/claude-terminals.js');

let failed = 0;
const ok = (c, l, extra = '') => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (c || !extra ? '' : '\n      ' + String(extra).replace(/\n/g, '\n      '))); if (!c) failed++; };
const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', HOME: T };
const git = (cwd, ...a) => execFileSync('git', a, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const status = (cwd) => git(cwd, 'status', '--porcelain', '--untracked-files=all').trim();
const GITIGNORE = 'node_modules/\n';

function repo(name) {
  const r = join(T, name);
  mkdirSync(join(r, 'sub'), { recursive: true });
  git(r, 'init', '-q', '-b', 'main');
  writeFileSync(join(r, '.gitignore'), GITIGNORE);
  writeFileSync(join(r, 'sub', 'a.txt'), 'a');
  git(r, 'add', '.');
  git(r, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'init');
  return r;
}

try {
  // ─── A dev Crundi ───
  process.env.CRUNDI_DEV = '1';
  {
    const r = repo('dev');
    const wt = join(T, 'dev-wt');
    git(r, 'worktree', 'add', '-q', '-b', 'feat', wt);
    writeHooksConfig(wt);
    ok(existsSync(join(wt, '.claude', 'settings.local.json')), 'dev: the hooks file is written in the worktree');
    ok(status(wt) === '', 'dev: the worktree stays clean in git status', status(wt));
    writeHooksConfig(r);
    ok(status(r) === '', 'dev: the main checkout stays clean too', status(r));
    ok(readFileSync(join(r, '.gitignore'), 'utf8') === GITIGNORE, 'dev: the tracked .gitignore is unchanged', readFileSync(join(r, '.gitignore'), 'utf8'));
    writeHooksConfig(join(r, 'sub'));
    ok(status(r) === '' && !existsSync(join(r, 'sub', '.gitignore')), 'dev: a project that is a sub-folder of the repository: clean, no .gitignore made there', status(r));
    ensureGitignore(r); // the attachments folder's call (webapp.js)
    ok(readFileSync(join(r, '.gitignore'), 'utf8') === GITIGNORE, 'dev: ensureGitignore alone leaves .gitignore as it is');
    const ex = readFileSync(join(r, '.git', 'info', 'exclude'), 'utf8');
    ok(['.mcp.json', 'crundi_attachments/', '**/.claude/settings.local.json'].every((n) => ex.split('\n').filter((l) => l.trim() === n).length === 1), 'dev: the names are in info/exclude, once each', ex);
    // A repository without a .gitignore: none is made.
    const bare = join(T, 'dev-none');
    mkdirSync(bare); git(bare, 'init', '-q', '-b', 'main');
    writeHooksConfig(bare);
    ok(!existsSync(join(bare, '.gitignore')) && status(bare) === '', 'dev: no .gitignore is created where there was none', status(bare));
    // info/exclude a link: left alone, and said.
    const linked = repo('dev-link');
    rmSync(join(linked, '.git', 'info', 'exclude'), { force: true });
    writeFileSync(join(T, 'elsewhere'), 'x\n');
    symlinkSync(join(T, 'elsewhere'), join(linked, '.git', 'info', 'exclude'));
    ok(ensureGitignore(linked) === false && readFileSync(join(T, 'elsewhere'), 'utf8') === 'x\n', 'dev: an info/exclude that is a link is not written through (and false is answered)');
  }
  // ─── An installed Crundi: as before ───
  delete process.env.CRUNDI_DEV;
  {
    const r = repo('inst');
    ensureGitignore(r);
    const gi = readFileSync(join(r, '.gitignore'), 'utf8');
    ok(gi.startsWith(GITIGNORE) && gi.includes('.claude/settings.local.json') && gi.includes('.mcp.json'), 'installed: the main checkout\'s .gitignore gets the names, as before', gi);
    const wt = join(T, 'inst-wt');
    git(r, 'worktree', 'add', '-q', '-b', 'feat', wt);
    git(r, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qam', 'ignore', '--allow-empty');
    writeHooksConfig(wt);
    ok(status(wt) === '' && readFileSync(join(wt, '.gitignore'), 'utf8') === GITIGNORE, 'installed: a worktree stays clean through info/exclude, its .gitignore untouched', status(wt));
  }
} finally {
  rmSync(T, { recursive: true, force: true });
}
if (failed) { console.log(`\n${failed} FAILED`); process.exit(1); }
console.log('\ndev git sight: all passed');
