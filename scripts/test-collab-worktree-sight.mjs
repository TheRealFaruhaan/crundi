#!/usr/bin/env node
// A collaborator sees no worktree but her own (docs/build/next-4.md, Collaborators; review finding F5), tried for real
// in the three sandboxes her git runs in:
//   - her chat: the installed Claude Code with the settings Crundi gives it (collaboratorSettings), its shell in its
//     own sandbox. The model is a small server here that asks for the commands below, as in
//     test-collab-chat-sandbox.mjs: nothing leaves this machine and nothing is spent;
//   - her services: serviceSandboxArgs (bubblewrap);
//   - the git the server runs for her (her Git tab): gitSandboxArgs (bubblewrap).
// In each, git works in her worktree (status, diff, log, commit, blame, fetch from a local remote) and
// `git -C . worktree list`, `git --no-pager worktree list` and the common dir's worktrees/ show nothing of another one.
// Two layouts: the repository inside the projects folder (hidden whole, as on the server) and outside any hidden
// folder (as the review's seed has it, a root outside home).
//
// The home is made here; no real file is read. Parts are skipped, loudly, without Linux, bubblewrap or Claude Code.
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, realpathSync, existsSync } from 'fs';
import { join } from 'path';
import { execFileSync, spawn, spawnSync } from 'child_process';
import { createServer } from 'http';

let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : '\n      ' + String(extra).slice(0, 900).replace(/\n/g, '\n      ')}`); if (!ok) failed++; };
const which = (b) => { try { return execFileSync('sh', ['-c', 'command -v ' + b], { encoding: 'utf8', env: { ...process.env, PATH: `${process.env.PATH}:${process.env.HOME}/.local/bin` } }).trim(); } catch { return ''; } };

const { sandboxStatus, capDropLauncher, chatHomeRead, worktreeGitPaths, serviceSandboxArgs, gitSandboxArgs } = await import('../src/collab-sandbox.js');
const { collaboratorSettings, collaboratorSandbox, ownerGitDenyWrite } = await import('../src/access-policy.js');

// What of the common dir is denied writing, on a made-up tree (no files, so on every system).
{
  const T = {
    '/c': ['objects', 'refs', 'logs', 'worktrees', 'HEAD', 'config', 'packed-refs'],
    '/c/refs': ['heads', 'tags'], '/c/refs/heads': ['main', 'collab'], '/c/refs/heads/collab': ['sam', 'other'],
    '/c/logs': ['HEAD', 'refs'], '/c/logs/refs': ['heads'], '/c/logs/refs/heads': ['main', 'collab'], '/c/logs/refs/heads/collab': ['sam'],
  };
  const list = (d) => { if (!T[d]) throw new Error('no ' + d); return T[d]; };
  const hers = ownerGitDenyWrite('/c', 'collab/sam', list);
  const owners = ['/c/HEAD', '/c/config', '/c/packed-refs', '/c/refs/tags', '/c/refs/heads/main', '/c/refs/heads/collab/other', '/c/logs/HEAD', '/c/logs/refs/heads/main'];
  check('deny write: everything of the owner beside the way to her branch', owners.every((x) => hers.includes(x)), JSON.stringify(hers));
  check('deny write: never her branch, a folder on her way, the objects or the records', !['/c/refs/heads/collab/sam', '/c/logs/refs/heads/collab/sam', '/c/refs/heads/collab', '/c/refs/heads', '/c/refs', '/c/objects', '/c/worktrees'].some((x) => hers.includes(x)), JSON.stringify(hers));
  const none = ownerGitDenyWrite('/c', '', list);
  check('deny write with no branch known: nothing in refs/heads is hers (fail closed)', ['/c/refs/heads/main', '/c/refs/heads/collab', '/c/logs/refs/heads/main', '/c/logs/refs/heads/collab', '/c/HEAD', '/c/refs/tags'].every((x) => none.includes(x)) && !none.includes('/c/objects'), JSON.stringify(none));
  check('deny write: nothing without a common dir', ownerGitDenyWrite('', 'collab/sam', list).length === 0);
}

if (process.platform !== 'linux' || !sandboxStatus().works) {
  console.log(`(SKIPPED: needs ${process.platform !== 'linux' ? 'Linux' : 'a working bubblewrap sandbox'})`);
  process.exit(0);
}
const claude = which('claude');
const SECRET = ['owner-feat', 'owner-secret-branch', 'factory-run-x', 'other-collab', 'late-one', 'late-secret'];
const leaks = (s) => SECRET.filter((x) => String(s).includes(x));

// The settings alone (no sandbox needed): every other record is denied by name, hers is readable and writable.
{
  const T = realpathSync(mkdtempSync('/var/tmp/crundi-collab-sight-'));
  try {
    for (const n of ['me', 'owner-feat', 'factory-run-x']) mkdirSync(join(T, 'r/.git/worktrees', n), { recursive: true });
    const c = join(T, 'r/.git'), own = join(c, 'worktrees/me');
    const sb = collaboratorSandbox({ root: '/w/me', gitDir: own, commonDir: c, branch: 'collab/sam' });
    const f = sb.filesystem;
    check('settings: the other records are denied by name, hers is not', f.denyRead.includes(join(c, 'worktrees/owner-feat')) && f.denyRead.includes(join(c, 'worktrees/factory-run-x')) && !f.denyRead.some((d) => d === own || d === join(c, 'worktrees')), JSON.stringify(f.denyRead));
    check('settings: hers is readable and writable', f.allowRead.includes(own) && f.allowWrite.includes(own), JSON.stringify(f));
    check('settings: nothing denied when her record is not in that common dir', !collaboratorSandbox({ root: '/w/me', gitDir: '/elsewhere/x', commonDir: c }).filesystem.denyRead.some((d) => d.includes('worktrees')), '');
  } finally { rmSync(T, { recursive: true, force: true }); }
}

function layout(T, inProjects) {
  const home = join(T, 'home');
  mkdirSync(home, { recursive: true });
  writeFileSync(join(home, '.gitconfig'), '[user]\n\tname = Owner\n\temail = owner@example.test\n');
  const env = { PATH: process.env.PATH.split(':').filter((d) => !d.startsWith(process.env.HOME || '\0')).join(':'), HOME: home, USERPROFILE: home, USER: 'x', SHELL: '/bin/bash', LANG: 'C.UTF-8' };
  const git = (cwd, ...a) => execFileSync('git', a, { cwd, env, stdio: 'pipe' }).toString();
  const projects = join(home, 'projects');
  const repo = inProjects ? join(projects, 'demo') : join(T, 'repos/demo');
  mkdirSync(repo, { recursive: true });
  git(repo, 'init', '-q', '-b', 'main');
  writeFileSync(join(repo, 'a.txt'), 'one\ntwo\n'); git(repo, 'add', '.'); git(repo, 'commit', '-qm', 'init');
  // The worktrees she must not see: the owner's (Crundi's root), a factory run's, another collaborator's.
  const roots = { crundi: join(T, 'roots/crundi'), factory: join(T, 'roots/factory'), collab: join(T, 'roots/collab') };
  git(repo, 'worktree', 'add', '-q', '-b', 'owner-secret-branch', join(roots.crundi, 'demo/owner-feat'));
  git(repo, 'worktree', 'add', '-q', '-b', 'factory/factory-run-x', join(roots.factory, 'factory-run-x'));
  git(repo, 'worktree', 'add', '-q', '-b', 'collab/other-collab', join(roots.collab, 'other-collab'));
  const root = join(roots.collab, 'me');
  git(repo, 'worktree', 'add', '-q', '-b', 'collab/sam', root);
  mkdirSync(join(repo, '.git/logs/refs/heads/collab'), { recursive: true });
  const cacheDir = join(T, 'roots/collab-cache/me'); mkdirSync(cacheDir, { recursive: true });
  // A remote she may fetch from: outside every hidden folder, like a mirror on the same disk.
  const remote = join(T, 'remote.git');
  git(T, 'clone', '-q', '--bare', repo, remote);
  const other = join(T, 'other'); git(T, 'clone', '-q', remote, other);
  writeFileSync(join(other, 'r.txt'), 'r'); git(other, 'add', '.'); git(other, 'commit', '-qm', 'remote side'); git(other, 'push', '-q', 'origin', 'main');
  const gp = worktreeGitPaths(root);
  const hide = [projects, roots.crundi, roots.factory, join(T, 'roots/collab-cache')];
  return { home, env, git, repo, root, cacheDir, remote, gp, roots, projects, hide, remoteTip: git(remote, 'rev-parse', 'main').trim(), ownerTip: git(repo, 'rev-parse', 'owner-secret-branch').trim(), ownerRefs: git(repo, 'for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads/main', 'refs/heads/owner-secret-branch').trim() };
}

// The same commands everywhere. A Bash() deny rule stops `git worktree …` in her chat by its prefix only; these
// are the forms that pass it.
const commands = (L) => ({
  status: 'git status -sb',
  diff: 'echo three >> a.txt && git diff --stat',
  commit: 'git commit -qam second && git log -1 --format=%s',
  log: 'git log --oneline -3',
  stash: 'echo s >> a.txt && git stash -q && git stash list | wc -l && git stash pop -q && git status --short a.txt',
  blame: 'git blame -s a.txt | wc -l; wc -l < a.txt',
  head: 'git rev-parse --abbrev-ref HEAD',
  fetch: `git fetch -q "${L.remote}" main && git rev-parse FETCH_HEAD`,
  wt1: 'git -C . worktree list; true',
  wt2: 'git --no-pager worktree list --porcelain; true',
  // Names, then what the records say (folder, branch): only the second part is judged (the names stay listed).
  records: `ls -A ${L.gp.commonDir}/worktrees 2>&1; echo ==; cat ${L.gp.commonDir}/worktrees/*/gitdir 2>&1; cat ${L.gp.commonDir}/worktrees/*/HEAD 2>&1; true`,
  all: 'git log --all --oneline >/dev/null && echo ALL-OK',
  // Not hers to write: the owner's branch and the shared refs (her writes are her own branch, objects and record).
  owners: 'git -C . update-ref refs/heads/owner-secret-branch HEAD 2>&1; git -C . update-ref refs/heads/main HEAD 2>&1; true',
  bwrap: 'tr "\\0" " " < /proc/1/cmdline; true',
  mounts: 'grep -E "worktrees|/demo/\\.git " /proc/self/mountinfo | cut -d" " -f1,2,4,5,6,9,10; true',
});

function judge(where, said, L, { shell = true } = {}) {
  check(`${where}: status`, /^## collab\/sam/m.test(said('status')), said('status'));
  check(`${where}: diff`, /a\.txt \| 1 \+/.test(said('diff')), said('diff'));
  // (The server's git also prints "Unable to create …/packed-refs.lock": git trying to tidy refs, which the sandbox
  // refuses; the commit is made. Older than this run.)
  check(`${where}: commit`, /^second$/m.test(said('commit')) && L.git(L.root, 'log', '-1', '--format=%s').trim() === 'second', said('commit'));
  check(`${where}: log`, /second/.test(said('log')) && /init/.test(said('log')), said('log'));
  // refs/stash is one for the whole repository, the owner's too: where it does not exist yet her chat may make it.
  console.log(`${/^1$/m.test(said('stash')) && /M a\.txt/.test(said('stash')) ? 'ok  ' : 'NOTE'} ${where}: stash ${/^1$/m.test(said('stash')) ? 'works' : 'is refused: ' + said('stash').split('\n').filter(Boolean).slice(-2).join(' / ')}`);
  check(`${where}: blame`, /^(\d+)\n\1$/.test(said('blame').replace(/ +/g, '')), said('blame'));
  check(`${where}: her branch`, said('head') === 'collab/sam', said('head'));
  check(`${where}: fetch from a local remote`, said('fetch').split('\n').pop() === L.remoteTip, said('fetch'));
  const late = (t) => t.replace(/^.*late-(one|secret).*$/gm, '');
  check(`${where}: git -C . worktree list shows no other worktree`, said('wt1').includes(L.root) && !leaks(late(said('wt1'))).length, said('wt1'));
  check(`${where}: git --no-pager worktree list neither`, said('wt2').includes(L.root) && !leaks(late(said('wt2'))).length, said('wt2'));
  if (L.late) console.log(`${/late-/.test(said('wt1') + said('wt2')) ? 'LIMIT' : 'ok  '} ${where}: a worktree the owner made after the chat started ${/late-/.test(said('wt1') + said('wt2')) ? 'is listed until the chat starts again' : 'is not listed'}`);
  if (shell) {
    const asked = /require approval|can't be checked/.test(said('records'));
    check(`${where}: the common dir's worktrees/ says nothing of another worktree${asked ? ' (outside her folder Claude Code asks the owner first)' : ''}`, asked || (/^me$/m.test(said('records')) && said('records').includes('==') && !leaks(late(said('records').split('==').slice(1).join(''))).length), said('records'));
  }
  check(`${where}: the owner's branch cannot be moved`, L.git(L.repo, 'rev-parse', 'owner-secret-branch').trim() === L.ownerTip, said('owners'));
  check(`${where}: the owner's branches and tags are still the owner's`, L.git(L.repo, 'for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads/main', 'refs/heads/owner-secret-branch').trim() === L.ownerRefs, said('owners'));
  check(`${where}: git log --all still works`, said('all') === 'ALL-OK', said('all'));
}

// ─── The git the server runs for her, and her services: bubblewrap as the server starts it ───
function viaBwrap(L, kind) {
  const C = commands(L);
  const out = {};
  for (const [n, cmd] of Object.entries(C)) {
    let launch;
    if (kind === 'git') {
      // gitSandboxArgs runs git itself: the shell parts of a command are run as several git calls.
      launch = null;
      const r = spawnSync('sh', ['-c', cmd.replace(/\bgit /g, 'gitx ')], {
        cwd: L.root, encoding: 'utf8', timeout: 30000,
        env: { ...L.env, PATH: `${join(L.home, '..', 'shim')}:${L.env.PATH}` },
      });
      out[n] = (r.stdout + r.stderr).trim();
      continue;
    }
    launch = serviceSandboxArgs({ worktree: L.root, cacheDir: L.cacheDir, hide: L.hide, cwd: L.root, command: cmd, env: L.env });
    if (!launch) { out[n] = 'NO-SANDBOX'; continue; }
    const r = spawnSync(launch.bin, launch.args, { cwd: L.root, encoding: 'utf8', timeout: 30000, env: L.env });
    out[n] = (r.stdout + r.stderr).trim();
  }
  return (n) => out[n] || '';
}

// A shim that runs every `gitx …` through gitSandboxArgs, as git-routes does for her.
function gitShim(T, L) {
  const dir = join(T, 'shim'); mkdirSync(dir, { recursive: true });
  const runner = join(dir, 'run.mjs');
  writeFileSync(runner, `
const { gitSandboxArgs } = await import(${JSON.stringify(new URL('../src/collab-sandbox.js', import.meta.url).href)});
const { spawnSync } = await import('child_process');
const L = ${JSON.stringify({ root: L.root, gitDir: L.gp.gitDir, commonDir: L.gp.commonDir, hide: L.hide })};
const s = gitSandboxArgs({ ...L, cwd: process.cwd(), args: process.argv.slice(2), env: process.env });
if (!s) { console.error('NO-SANDBOX'); process.exit(3); }
const r = spawnSync(s.bin, s.args, { stdio: 'inherit', env: s.env });
process.exit(r.status == null ? 1 : r.status);
`);
  writeFileSync(join(dir, 'gitx'), `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(runner)} "$@"\n`, { mode: 0o755 });
}

// ─── Her chat: the installed Claude Code ───
async function viaChat(L, { unixSockets = false } = {}) {
  const C = commands(L);
  const names = Object.keys(C), got = {};
  const readTarget = join(L.gp.commonDir, 'worktrees', 'owner-feat', 'gitdir');
  let asked = 0, server = null;
  const sse = (res, content, stop) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const ev = (type, o) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...o })}\n\n`);
    ev('message_start', { message: { id: 'msg_' + asked, type: 'message', role: 'assistant', model: 'claude-haiku-4-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } });
    ev('content_block_start', { index: 0, content_block: content.type === 'text' ? { type: 'text', text: '' } : { ...content, input: {} } });
    ev('content_block_delta', { index: 0, delta: content.type === 'text' ? { type: 'text_delta', text: content.text } : { type: 'input_json_delta', partial_json: JSON.stringify(content.input) } });
    ev('content_block_stop', { index: 0 });
    ev('message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 1 } });
    ev('message_stop', {});
    res.end();
  };
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      let m = {};
      try { m = JSON.parse(body); } catch { /* not a message */ }
      if (!/\/v1\/messages(\?|$)/.test(req.url)) { res.writeHead(req.url.includes('count_tokens') ? 200 : 404, { 'content-type': 'application/json' }); res.end('{"input_tokens":1}'); return; }
      for (const msg of m.messages || []) for (const c of Array.isArray(msg.content) ? msg.content : []) {
        if (c.type === 'tool_result') got[c.tool_use_id] = Array.isArray(c.content) ? c.content.map((x) => x.text || '').join('') : String(c.content || '');
      }
      const hasBash = (m.tools || []).some((t) => t.name === 'Bash');
      const next = hasBash ? names.find((n) => !('toolu_' + n in got)) : '';
      asked++;
      // The owner makes a worktree while her chat runs: it must be as hidden as the ones from before.
      if (next === 'wt1' && !L.late) { L.late = true; L.git(L.repo, 'worktree', 'add', '-q', '-b', 'late-secret', join(L.roots.crundi, 'demo/late-one')); }
      if (next && asked < 40) sse(res, { type: 'tool_use', id: 'toolu_' + next, name: 'Bash', input: { command: C[next], description: next } }, 'tool_use');
      else if (hasBash && !('toolu_read' in got) && asked < 40) sse(res, { type: 'tool_use', id: 'toolu_read', name: 'Read', input: { file_path: readTarget } }, 'tool_use');
      else sse(res, { type: 'text', text: 'ALL-DONE' }, 'end_turn');
    });
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  try {
    const settings = collaboratorSettings({
      root: L.root, gitDir: L.gp.gitDir, commonDir: L.gp.commonDir, branch: 'collab/sam', cacheDir: L.cacheDir,
      projectsDir: L.projects, worktreesRoot: L.roots.collab, extraDenyRead: L.hide.slice(1), dataDir: join(L.home, 'data'), home: L.home,
      homeRead: chatHomeRead({ env: L.env, closed: L.hide }),
    });
    // Only where the host refuses the seccomp helper its nested user namespace (Ubuntu's stock AppArmor without the
    // bwrap profile setupSandbox installs): the unix-socket filter is left out, every mount stays as it is.
    if (unixSockets) settings.sandbox.network = { ...settings.sandbox.network, allowAllUnixSockets: true };
    const drop = capDropLauncher();
    const args = [...drop.prefix, claude, '-p', 'go', '--restricted', '--tools', 'Bash,Read', '--settings', JSON.stringify(settings), '--strict-mcp-config', '--permission-mode', 'acceptEdits', '--model', 'claude-haiku-4-5', '--output-format', 'stream-json', '--verbose', ...(process.env.SIGHT_DEBUG ? ['--debug'] : [])];
    const out = await new Promise((done) => {
      const p = spawn(drop.bin, args, { cwd: L.root, stdio: ['ignore', 'pipe', 'pipe'], env: { ...L.env, ANTHROPIC_BASE_URL: `http://127.0.0.1:${server.address().port}`, ANTHROPIC_API_KEY: 'made-up', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_AUTOUPDATER: '1' } });
      let o = '';
      const t = setTimeout(() => p.kill(), 150_000);
      p.stdout.on('data', (d) => { o += d; }); p.stderr.on('data', (d) => { o += d; });
      p.on('close', (code) => { clearTimeout(t); done({ code, text: o }); });
    });
    const said = (n) => (got['toolu_' + n] || '').replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trim();
    if (process.argv.includes('--show')) for (const n of [...names, 'read']) console.log(`--- ${n}\n${said(n)}`);
    if (process.env.SIGHT_DEBUG) { try { execFileSync('sh', ['-c', `mkdir -p /tmp/rv/sight-debug && cp -r "${L.home}/.claude/debug" /tmp/rv/sight-debug/$(date +%s%N) 2>/dev/null; true`]); } catch { /* none */ } }
    if (process.env.SIGHT_DEBUG) console.log(out.text.split('\n').filter((l) => /Sandbox Linux|worktrees\/me|bwrap/.test(l)).slice(0, 60).join('\n'));
    check('chat: starts and answers', out.code === 0 && out.text.includes('ALL-DONE'), out.text.slice(-1200));
    said.helperRefused = /apply-seccomp: write \/proc\/self\/setgroups/.test(said('status'));
    return said;
  } finally { server.close(); }
}

for (const inProjects of process.env.SIGHT_LAYOUT ? [process.env.SIGHT_LAYOUT === 'projects'] : [true, false]) {
  const tag = inProjects ? 'repo in projects' : 'repo outside home';
  console.log(`\n# ${tag}`);
  if (process.env.SIGHT_ONLY !== 'chat') {
    // Her services. A service is not git's place (the projects are hidden from it whole): what it must not do is
    // see another worktree when the repository is not hidden.
    const T = realpathSync(mkdtempSync('/var/tmp/crundi-collab-sight-'));
    try {
      const L = layout(T, inProjects);
      const said = viaBwrap(L, 'service');
      check(`service (${tag}): no other worktree in git worktree list`, !leaks(said('wt1') + said('wt2')).length, said('wt1') + '\n' + said('wt2'));
      check(`service (${tag}): nor in the common dir's worktrees/`, !leaks(said('records')).length, said('records'));
    } finally {
      try { rmSync(T, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); } catch { /* a temp folder */ }
    }
    // The server's git, on a fresh layout. Each git call is sandboxed on its own; the shell around them is not,
    // so the common dir's folder is judged by git's own listing only.
    const T1 = realpathSync(mkdtempSync('/var/tmp/crundi-collab-sight-'));
    try {
      const L = layout(T1, inProjects);
      gitShim(T1, L);
      judge(`server's git (${tag})`, viaBwrap(L, 'git'), L, { shell: false });
    } finally {
      try { rmSync(T1, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); } catch { /* a temp folder */ }
    }
  }
  if (!claude) { console.log(`(SKIPPED: her chat (${tag}); it needs Claude Code)`); continue; }
  const T2 = realpathSync(mkdtempSync('/var/tmp/crundi-collab-sight-'));
  try {
    let L = layout(T2, inProjects);
    let said = await viaChat(L);
    if (said.helperRefused) {
      console.log('(this host refuses the seccomp helper a nested user namespace: her chat again, without the unix-socket filter, same mounts)');
      rmSync(T2, { recursive: true, force: true }); mkdirSync(T2);
      L = layout(T2, inProjects);
      said = await viaChat(L, { unixSockets: true });
    }
    judge(`chat (${tag})`, said, L);
    check(`chat (${tag}): the Read tool cannot read another worktree's record`, !said('read').includes(join(L.roots.crundi, 'demo/owner-feat/.git')), said('read'));
  } finally {
    try { rmSync(T2, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); } catch { /* a temp folder */ }
  }
}
if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\ncollaborator worktree sight: all passed');
process.exit(0);
