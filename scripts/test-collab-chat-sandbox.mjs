#!/usr/bin/env node
// What a collaborator's chat can read of the server's home, tried for real: the installed Claude Code runs with the
// settings Crundi gives it and its shell in its own sandbox. The model is a small server here that asks for the shell
// commands below and gets their output back, so nothing leaves this machine and nothing is spent.
//
// The home is made here; no real file is read. Skipped, loudly, without Linux, bubblewrap or Claude Code.
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, copyFileSync, chmodSync, rmSync, symlinkSync, realpathSync, existsSync } from 'fs';
import { join } from 'path';
import { execFileSync, spawn } from 'child_process';
import { createServer } from 'http';

let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' ' + extra}`); if (!ok) failed++; };
// ~/.local/bin too: where Claude Code's installer puts it, often not on a service's PATH.
const which = (b) => { try { return execFileSync('sh', ['-c', 'command -v ' + b], { encoding: 'utf8', env: { ...process.env, PATH: `${process.env.PATH}:${process.env.HOME}/.local/bin` } }).trim(); } catch { return ''; } };

const { sandboxStatus, capDropLauncher, chatHomeRead, worktreeGitPaths } = await import('../src/collab-sandbox.js');
const claude = process.platform === 'linux' ? which('claude') : '';
if (process.platform !== 'linux' || !sandboxStatus().ok || !claude) {
  console.log(`(SKIPPED: a collaborator's chat was not tried here; it needs ${process.platform !== 'linux' ? 'Linux' : !claude ? 'Claude Code' : 'bubblewrap and socat'})`);
  process.exit(0);
}
const { collaboratorSettings } = await import('../src/access-policy.js');

// Not under /tmp, which the sandbox treats on its own.
const T = realpathSync(mkdtempSync('/var/tmp/crundi-collab-chat-'));
let server = null;
try {
  const home = join(T, 'home');
  const put = (path, text) => { mkdirSync(join(home, path, '..'), { recursive: true }); writeFileSync(join(home, path), text); };
  const KEYS = ['.dokploy_key', 'push-key.json', '.docker/config.json', '.bash_history', '.ssh/id_test', '.config/gh/hosts.yml', '.npmrc', '.claude/notes.txt', 'projects/other/secret.txt', 'data/.api-key', 'wt/other/secret.txt', '.cargo/credentials.toml'];
  for (const k of KEYS) put(k, 'HIDDEN-' + k);
  // A node, a python and a tool of the home's own, as a version manager leaves them.
  mkdirSync(join(home, '.nvm/versions/node/v1/bin'), { recursive: true });
  copyFileSync(realpathSync(process.execPath), join(home, '.nvm/versions/node/v1/bin/node'));
  chmodSync(join(home, '.nvm/versions/node/v1/bin/node'), 0o755);
  put('.nvm/versions/node/v1/lib/node_modules/npm/cli.js', '#!/usr/bin/env node\nconsole.log("NPM-OF-THE-HOME")\n');
  chmodSync(join(home, '.nvm/versions/node/v1/lib/node_modules/npm/cli.js'), 0o755);
  symlinkSync('../lib/node_modules/npm/cli.js', join(home, '.nvm/versions/node/v1/bin/npm'));
  put('.local/bin/mytool', '#!/bin/sh\necho TOOL-OF-THE-HOME\n'); chmodSync(join(home, '.local/bin/mytool'), 0o755);
  put('.local/lib/python3/site-packages/mine.py', 'print("PY-OF-THE-HOME")\n');
  put('.cargo/bin/mycargo', '#!/bin/sh\necho CARGO-OF-THE-HOME\n'); chmodSync(join(home, '.cargo/bin/mycargo'), 0o755);
  put('.gitconfig', '[user]\n\tname = Owner\n\temail = owner@example.test\n');

  const env = { PATH: ['.nvm/versions/node/v1/bin', '.local/bin', '.cargo/bin'].map((d) => join(home, d)).join(':') + ':' + process.env.PATH.split(':').filter((d) => !d.startsWith(process.env.HOME || '\0')).join(':'), HOME: home, USERPROFILE: home, USER: 'x', SHELL: '/bin/bash', LANG: 'C.UTF-8' };
  const git = (cwd, ...a) => execFileSync('git', a, { cwd, env, stdio: 'pipe' }).toString();
  const repo = join(home, 'projects/demo');
  mkdirSync(repo, { recursive: true });
  git(repo, 'init', '-q', '-b', 'main'); writeFileSync(join(repo, 'a.txt'), 'a'); git(repo, 'add', '.'); git(repo, 'commit', '-qm', 'init');
  const root = join(home, 'wt/me');
  git(repo, 'worktree', 'add', '-q', '-b', 'collab/sam', root);
  mkdirSync(join(repo, '.git/logs/refs/heads/collab'), { recursive: true });
  const cacheDir = join(home, 'wt-cache/me'); mkdirSync(cacheDir, { recursive: true });
  put('wt-cache/other/secret.txt', 'HIDDEN-cache'); KEYS.push('wt-cache/other/secret.txt');

  const COMMANDS = {
    keys: KEYS.map((k) => `cat "${join(home, k)}" 2>&1`).join('; ') + '; true',
    list: `ls -A "${home}"`,
    node: 'node -e "console.log(\'NODE-OK \' + process.execPath)"',
    npm: 'npm --version',
    tool: 'mytool && mycargo',
    python: `python3 -c "import sys; sys.path.insert(0, '${join(home, '.local/lib/python3/site-packages')}'); import mine"`,
    commit: 'echo b > b.txt && git add b.txt && git commit -qm second && git log -1 --format="%s by %an" && git status --short',
    cache: `echo kept > "${cacheDir}/x" && cat "${cacheDir}/x"`,
    write: `echo no > "${join(home, 'mine.txt')}"; echo no > "${join(repo, 'a.txt')}"; true`,
  };

  // ─── The model ───
  const names = Object.keys(COMMANDS);
  let got = {}, asked = 0;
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
      const next = (m.tools || []).some((t) => t.name === 'Bash') ? names.find((n) => !('toolu_' + n in got)) : '';
      asked++;
      if (next && asked < 40) sse(res, { type: 'tool_use', id: 'toolu_' + next, name: 'Bash', input: { command: COMMANDS[next], description: next } }, 'tool_use');
      else sse(res, { type: 'text', text: 'ALL-DONE' }, 'end_turn');
    });
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));

  // ─── The chat, as src/claude-ui.js starts it ───
  const closed = ['projects', 'wt', 'wt-cache', 'data'].map((d) => join(home, d));
  const gp = worktreeGitPaths(root);
  const settings = collaboratorSettings({
    root, gitDir: gp.gitDir, commonDir: gp.commonDir, branch: 'collab/sam', cacheDir,
    projectsDir: closed[0], worktreesRoot: closed[1], extraDenyRead: [closed[2]], dataDir: closed[3], home, homeRead: chatHomeRead({ env, closed }),
  });
  const drop = capDropLauncher();
  const chat = (sets) => new Promise((done) => {
    const args = [...drop.prefix, claude, '-p', 'go', '--restricted', '--tools', 'Bash,Read', '--settings', JSON.stringify(sets), '--strict-mcp-config', '--permission-mode', 'acceptEdits', '--model', 'claude-haiku-4-5', '--output-format', 'stream-json', '--verbose'];
    const p = spawn(drop.bin, args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], env: { ...env, ANTHROPIC_BASE_URL: `http://127.0.0.1:${server.address().port}`, ANTHROPIC_API_KEY: 'made-up', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_AUTOUPDATER: '1' } });
    let o = '';
    const t = setTimeout(() => p.kill(), 100_000);
    p.stdout.on('data', (d) => { o += d; }); p.stderr.on('data', (d) => { o += d; });
    p.on('close', (code) => { clearTimeout(t); done({ code, text: o }); });
  });
  // Claude Code adds notes of its own after a command's output.
  const said = (n) => (got['toolu_' + n] || '').replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trim();
  let out = await chat(settings);
  // Some hosts (Ubuntu with kernel.apparmor_restrict_unprivileged_userns=1) refuse Claude Code's seccomp helper a
  // nested user namespace, and then every sandboxed command fails before it starts, so none of them ran. Again
  // without the unix-socket filter, which is the one thing that helper adds: the same mounts, the same denies (F26).
  if (Object.values(got).some((t) => /apply-seccomp: write \/proc\/self\/setgroups/.test(t))) {
    console.log('(this host refuses the seccomp helper a nested user namespace: the chat again, with sandbox.network.allowAllUnixSockets, same mounts)');
    got = {}; asked = 0;
    out = await chat({ ...settings, sandbox: { ...settings.sandbox, network: { ...(settings.sandbox?.network || {}), allowAllUnixSockets: true } } });
  }
  if (process.argv.includes('--show')) for (const n of names) console.log(`--- ${n}\n${said(n)}`);
  check('the chat starts and answers', out.code === 0 && out.text.includes('ALL-DONE'), out.text.slice(-1500));
  check('every command ran', names.every((n) => 'toolu_' + n in got), names.filter((n) => !('toolu_' + n in got)).join(', '));
  check('no key, sign-in, other project, cache or worktree in the home can be read', said('keys').length > 0 && !said('keys').includes('HIDDEN-'), (said('keys').match(/HIDDEN-\S+/g) || []).join(' '));
  check('nor do its names show', said('list').length > 0 && !/dokploy|push-key|bash_history|\.npmrc/.test(said('list')), said('list'));
  check('node of the home works', said('node') === 'NODE-OK ' + join(home, '.nvm/versions/node/v1/bin/node'), said('node'));
  check('its npm too', said('npm') === 'NPM-OF-THE-HOME', said('npm'));
  check('and the tools on PATH, with .cargo\'s key still shut', said('tool') === 'TOOL-OF-THE-HOME\nCARGO-OF-THE-HOME', said('tool'));
  check('python finds the packages beside its folder', said('python') === 'PY-OF-THE-HOME', said('python'));
  check('git commits as the owner set it', /^second by Owner$/m.test(said('commit')) && git(root, 'log', '-1', '--format=%s').trim() === 'second', said('commit'));
  check('their cache is theirs to write', said('cache') === 'kept', said('cache'));
  check('nothing else of the home is', !existsSync(join(home, 'mine.txt')) && readFileSync(join(repo, 'a.txt'), 'utf8') === 'a', said('write'));
} finally {
  if (server) server.close();
  try { rmSync(T, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); } catch { /* a temp folder */ }
}
if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\ncollaborator chat sandbox: all passed');
process.exit(0);
