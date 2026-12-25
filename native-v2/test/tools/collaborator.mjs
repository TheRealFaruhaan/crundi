#!/usr/bin/env node
// A collaborator on a stub server (tools/stub-server.sh): one invitation to one project, as the owner's Info tab makes
// it (src/collaborators.js create), written beside the server's data, so it needs no sandbox on the machine. Invented
// data: Noor, her passcode, her branch. The project becomes a repository with one commit if it is not one yet, and her
// worktree goes in the stub server's own home, where the server keeps them; nothing outside the test server's folders.
//
//   node native-v2/test/tools/collaborator.mjs <port> [project alias] [project folder]
//     prints { name, passcode, project, branch, worktree }; sign in with POST /api/auth/collab { name, passcode }
//
// As a module: invite({ port, project, dir }) gives the same.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes, scryptSync } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const NOOR = { name: 'Noor', passcode: 'amber-fjord-willow-0c1d' };

export function invite({ port, project = 'demo', dir = '', hours = 7 * 24 } = {}) {
  const D = `/tmp/crundi-devtest-${port}`, home = `${D}-home`, data = join(D, 'data');
  // Only a stub server's: its home is a folder of its own (a plain test server's is the person's).
  if (!existsSync(data) || !existsSync(home)) throw new Error(`no stub server on ${port} (tools/stub-server.sh ${port})`);
  const folder = dir || join(D, 'proj');
  const git = (args, cwd = folder) => execFileSync('git', ['-c', 'user.name=Aisha', '-c', 'user.email=aisha@example.com', ...args], { cwd, stdio: 'pipe' }).toString().trim();
  let repo = false;
  try { repo = git(['rev-parse', '--is-inside-work-tree']) === 'true'; } catch { /* not one */ }
  if (!repo) {
    git(['init', '-q', '-b', 'main']);
    if (!existsSync(join(folder, 'README.md'))) writeFileSync(join(folder, 'README.md'), '# Demo\n\nThe tides page and its tests.\n');
    git(['add', '-A']); git(['commit', '-q', '-m', 'First page']);
  }
  const tag = randomBytes(3).toString('hex'), branch = `collab/noor-${tag}`, worktree = join(home, 'crundi-worktrees', `${project}--noor-${tag}`);
  mkdirSync(join(home, 'crundi-worktrees'), { recursive: true });
  git(['worktree', 'add', '-q', '-b', branch, worktree, 'HEAD']);
  const salt = randomBytes(16).toString('hex'), now = Date.now();
  const rec = {
    id: randomBytes(8).toString('hex'), name: NOOR.name, project, telegram: '',
    passSalt: salt, passHash: scryptSync(NOOR.passcode, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex'),
    apiKey: randomBytes(32).toString('hex'), worktreePath: worktree, branch, baseCommit: git(['rev-parse', 'HEAD']),
    createdAt: now, expiresAt: now + hours * 3600_000, ttlHours: hours, tokenLimit: 0, tokensUsed: 0, usageAt: 0,
    revoked: false, seenAt: 0, briefed: true,
  };
  const file = join(data, 'collaborators.json');
  let all = [];
  try { all = JSON.parse(readFileSync(file, 'utf8')).collaborators || []; } catch { /* the first */ }
  writeFileSync(file, JSON.stringify({ collaborators: [...all, rec] }, null, 2), { mode: 0o600 });
  return { ...NOOR, project, branch, worktree };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [port, project, dir] = process.argv.slice(2);
  if (!(Number(port) > 1024)) { console.error('usage: collaborator.mjs <port> [project alias] [project folder]'); process.exit(2); }
  console.log(JSON.stringify(invite({ port: Number(port), project: project || 'demo', dir: dir || '' }), null, 2));
}
