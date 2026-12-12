#!/usr/bin/env node
/**
 * test-workers-real.mjs — the real crundi-worker binary (worker/, Rust)
 * against the real server side (src/workers.js), end to end.
 *
 * Skipped (passes) when no worker binary has been built: the Rust build is
 * not part of npm run check. Looks in CRUNDI_WORKER_BIN, worker/target, and
 * the shared target folder ~/.cache/crundi-native-target.
 *
 * Covers: join with a code; headless: online with real info and labels; a
 * terminal running a command; the owner's pause reaching it; revoke ending it
 * with exit 3; embedded mode (the PC client's): JSON status lines, online,
 * and exit when stdin closes; a whole chat on the PC (phase 4): a fake
 * `claude` on PATH, driven by claude-ui through the worker, calling a Crundi
 * tool through `crundi-worker mcp`, its work coming back as a branch; a chat
 * with a 100 MB file (sparse, never sent) and a cache folder: both in the
 * preview, left behind when unticked, and a cancel mid-way leaving nothing;
 * what is kept on the PC and cleaning it up (worker storage): a chat's folder
 * in the report with its size, refused while it runs, refused with work that
 * was not brought back and removed when confirmed, removed once its work is
 * here, and the chat started again after its folder went.
 *
 * Run: node scripts/test-workers-real.mjs
 */
import { createServer } from 'node:http';
import { mkdtempSync, rmSync, statSync, readFileSync, mkdirSync, writeFileSync, existsSync, truncateSync, readdirSync, utimesSync } from 'node:fs';
import { randomBytes, createHash } from 'node:crypto';
import { tmpdir, homedir } from 'node:os';
import { join, dirname, resolve as resolvePathAbs } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, execFileSync } from 'node:child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const exe = process.platform === 'win32' ? 'crundi-worker.exe' : 'crundi-worker';
const bin = [process.env.CRUNDI_WORKER_BIN, join(root, 'worker/target/release', exe), join(root, 'worker/target/debug', exe),
  join(homedir(), '.cache/crundi-native-target/release', exe), join(homedir(), '.cache/crundi-native-target/debug', exe)]
  .filter(Boolean).find(p => { try { return statSync(p).isFile(); } catch { return false; } });
if (!bin) { console.log('SKIP  no crundi-worker binary built (worker/); nothing to run'); process.exit(0); }

let failed = 0;
const ok = (c, l, extra = '') => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (c ? '' : '  ' + String(extra).slice(0, 400))); if (!c) failed++; };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 60000) { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(50); } return null; }

const dir = mkdtempSync(join(tmpdir(), 'workers-real-'));

// A fake `claude` on PATH (before any worker starts: it probes for claude once).
// It answers --version, the initialize request, and for each message: calls a
// Crundi tool through the MCP server in its --mcp-config, commits a file,
// leaves one change uncommitted, and says what it saw.
const fakeBin = join(dir, 'fake-bin');
mkdirSync(fakeBin, { recursive: true });
if (process.platform !== 'win32') {
  writeFileSync(join(fakeBin, 'claude'), `#!/usr/bin/env node
const fs = require('fs'), cp = require('child_process'), rl = require('readline');
const args = process.argv.slice(2);
if (args.includes('--version')) { console.log('2.1.999 (Claude Code)'); process.exit(0); }
const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
const cfg = JSON.parse(fs.readFileSync(args[args.indexOf('--mcp-config') + 1], 'utf8')).mcpServers.crundi;
function mcp() {
  return new Promise((resolve) => {
    const p = cp.spawn(cfg.command, cfg.args, { stdio: ['pipe', 'pipe', 'inherit'] });
    const got = {}; let buf = '';
    p.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); try { const m = JSON.parse(l); if (m.id) got[m.id] = m; } catch {} }
      if (got[2] && got[3]) { p.kill(); resolve(got); } });
    const w = (o) => p.stdin.write(JSON.stringify(o) + '\\n');
    w({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'fake', version: '1' } } });
    w({ jsonrpc: '2.0', method: 'notifications/initialized' });
    w({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    w({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'kanban_list', arguments: {} } });
    setTimeout(() => resolve(got), 20000);
  });
}
// Several tools/call in one go; resolves with their answers' text, in order.
function mcpCalls(calls) {
  return new Promise((resolve) => {
    const p = cp.spawn(cfg.command, cfg.args, { stdio: ['pipe', 'pipe', 'inherit'] });
    const got = {}; let buf = '';
    const done = () => resolve(calls.map((c, i) => { const r = got[10 + i]; const t = r && r.result && r.result.content && r.result.content[0]; return t ? t.text : 'no answer'; }));
    p.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); try { const m = JSON.parse(l); if (m.id) got[m.id] = m; } catch {} }
      if (calls.every((c, i) => got[10 + i])) { p.kill(); done(); } });
    const w = (o) => p.stdin.write(JSON.stringify(o) + '\\n');
    w({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'fake', version: '1' } } });
    w({ jsonrpc: '2.0', method: 'notifications/initialized' });
    calls.forEach((c, i) => w({ jsonrpc: '2.0', id: 10 + i, method: 'tools/call', params: c }));
    setTimeout(done, 30000);
  });
}
rl.createInterface({ input: process.stdin }).on('line', async (line) => {
  let m; try { m = JSON.parse(line); } catch { return; }
  if (m.type === 'control_request' && m.request && m.request.subtype === 'initialize') { out({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response: { commands: [] } } }); return; }
  if (m.type !== 'user') return;
  out({ type: 'system', subtype: 'init', session_id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', tools: [] });
  if (/show what you made/.test(JSON.stringify(m))) {
    // A picture and a file made HERE, shown by the paths they have here.
    fs.mkdirSync('out', { recursive: true });
    fs.writeFileSync('shot.png', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'));
    fs.writeFileSync('out/report.txt', 'made on the PC by claude\\n');
    const r = await mcpCalls([
      { name: 'show_image', arguments: { path: 'shot.png', caption: 'the shot' } },
      { name: 'show_file', arguments: { path: require('path').join(process.cwd(), 'out', 'report.txt') } },
      { name: 'show_file', arguments: { path: 'not-made.txt' } },
    ]);
    out({ type: 'assistant', message: { id: 'a2', role: 'assistant', content: [{ type: 'text', text: 'shown=' + JSON.stringify(r) }] }, parent_tool_use_id: null });
    out({ type: 'result', subtype: 'success', num_turns: 1, total_cost_usd: 0 });
    return;
  }
  if (/fetch what the server has/.test(JSON.stringify(m))) {
    // A file that is on the SERVER (a media item), and a widget whose files are written HERE.
    fs.mkdirSync('.crundi/widgets/real-widget', { recursive: true });
    fs.writeFileSync('.crundi/widgets/real-widget/index.html', '<b>written on the PC</b>');
    const r = await mcpCalls([
      { name: 'media_get', arguments: { id: 'm-real' } },
      { name: 'media_list', arguments: {} },
      { name: 'widget_render', arguments: { id: 'real-widget' } },
    ]);
    // What claude would do next: open the file at the path the answer gave, with its own file tools.
    let read = '';
    try { read = fs.readFileSync(JSON.parse(r[0]).item.path, 'utf8'); } catch (err) { read = 'COULD NOT READ: ' + err.message; }
    out({ type: 'assistant', message: { id: 'a3', role: 'assistant', content: [{ type: 'text', text: 'fetched=' + JSON.stringify({ r, read }) }] }, parent_tool_use_id: null });
    out({ type: 'result', subtype: 'success', num_turns: 1, total_cost_usd: 0 });
    return;
  }
  const r = await mcp();
  const tools = ((r[2] || {}).result || {}).tools || [];
  const text = (((r[3] || {}).result || {}).content || [])[0];
  fs.writeFileSync('from-claude.txt', 'made by the PC claude\\n');
  const g = (...a) => cp.execFileSync('git', ['-c', 'user.name=pc', '-c', 'user.email=pc@pc', ...a]);
  let gitErr = '';
  try { g('add', 'from-claude.txt'); g('commit', '-qm', 'from the PC'); } catch (err) { gitErr = ' gitErr=' + String(err.message).split('\\n')[0] + ' ls=' + fs.readdirSync('.').join(','); }
  fs.appendFileSync('hello.txt', 'uncommitted on the PC\\n');
  out({ type: 'assistant', message: { id: 'a1', role: 'assistant', content: [{ type: 'text', text: 'tools=' + tools.length + ' cwd=' + process.cwd() + ' kanban=' + (text ? text.text : 'none').replace(/\\s+/g, ' ') + gitErr }] }, parent_tool_use_id: null });
  out({ type: 'result', subtype: 'success', num_turns: 1, total_cost_usd: 0 });
});
`, { mode: 0o755 });
  process.env.PATH = fakeBin + ':' + process.env.PATH;
}
// The PC "clones from GitHub": that URL is this test's own repository.
const fakeGh = 'https://github.com/someone/real-proj.git';
const projectsDir = join(dir, 'projects');
const realProj = join(projectsDir, 'proj');
const gitCfg = join(dir, 'gitconfig');
writeFileSync(gitCfg, `[url "file://${realProj}"]\n\tinsteadOf = ${fakeGh}\n[user]\n\tname = t\n\temail = t@t\n`);
process.env.GIT_CONFIG_GLOBAL = gitCfg;
process.env.DATA_DIR = join(dir, 'data');
process.env.PROJECTS_DIR = projectsDir;
// After the data folder is named: the chat media module (where a PC's files are kept) reads it when loaded.
const { createWorkersService } = await import('../src/workers.js');
const chatMedia = await import('../src/chat-media.js');

const mcpCalls = [];
// A file in the server's media store (several pieces long): what media_get names.
const NOTE_TEXT = 'kept on the server\n' + 'n'.repeat(600_000);
const serverNote = join(dir, 'data', 'media', 'ab', 'cd-server-note.txt');
mkdirSync(dirname(serverNote), { recursive: true });
writeFileSync(serverNote, NOTE_TEXT);
let url = '';
// "Bring changes back" as it goes (what the owner's screens are told).
const pullEvents = [];
let onPullEvent = null;
// Ending a chat properly before its folder is removed (what src/webapp.js gives): set where the chats are made.
let endChatFor = null;
const svc = createWorkersService({ dataDir: dir, serverVersion: 'test', mcpApi: () => ({ url, key: 'k-test' }),
  onPull: (chat, pull) => { pullEvents.push(pull); if (onPullEvent) onPullEvent(pull); },
  endChat: (chat) => (endChatFor ? endChatFor(chat) : false) });
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname;
  if (path === '/api/mcp/call' && req.method === 'POST') {
    const parts = []; for await (const c of req) parts.push(c);
    const body = JSON.parse(Buffer.concat(parts).toString('utf8'));
    mcpCalls.push({ key: req.headers['x-api-key'], ...body });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    // show_image / show_file: what src/webapp.js does with the path it is given.
    if (/^show_(image|video|audio|file)$/.test(body.tool || '')) {
      const a = body.args || {};
      const items = [];
      if (a.path) items.push({ path: String(a.path), caption: a.caption });
      for (const p of (Array.isArray(a.paths) ? a.paths : [])) items.push(typeof p === 'string' ? { path: p } : { path: String((p && p.path) || ''), caption: p && p.caption });
      let r; try { r = chatMedia.addMedia(String(a.sessionId || ''), body.tool.slice(5), items); } catch (err) { r = { ok: false, error: err.message }; }
      res.end(JSON.stringify(r.ok ? { ok: true, shown: r.items.length, items: r.items } : r));
      return;
    }
    // media_get / media_list: an item whose file is in the server's media store (src/webapp.js gives its path there).
    if (body.tool === 'media_get' || body.tool === 'media_list') {
      const it = { id: 'm-real', originalName: 'server note.txt', mime: 'text/plain', size: statSync(serverNote).size, path: serverNote };
      res.end(JSON.stringify(body.tool === 'media_get' ? { ok: true, item: it } : { ok: true, items: [it] }));
      return;
    }
    // widget_render: what the tool was given as the PC's folder, and the widget's folder on the server (widget-api.js names it).
    if (body.tool === 'widget_render') {
      let saw = null;
      try { saw = readFileSync(join(String((body.args || {}).pcSource || ''), 'index.html'), 'utf8'); } catch { /* none given */ }
      res.end(JSON.stringify({ ok: true, sawFromPc: saw, sourceDir: join(realProj, '.crundi', 'widgets', 'real-widget') }));
      return;
    }
    res.end(JSON.stringify({ ok: true, board: 'stub', alias: body.args && body.args.alias }));
    return;
  }
  if (await svc.handlePublic(req, res, path)) return;
  res.writeHead(404); res.end();
});
server.on('upgrade', (req, socket, head) => { if (!svc.handleUpgrade(req, socket, head)) socket.destroy(); });
await new Promise(r => server.listen(0, '127.0.0.1', r));
url = `http://127.0.0.1:${server.address().port}`;
const cfg = join(dir, 'config.json');
const work = join(dir, 'work');
console.log(`      binary: ${bin}`);

const procs = [];
function run(args, { stdin = 'ignore' } = {}) {
  const p = spawn(bin, args, { stdio: [stdin, 'pipe', 'pipe'], env: { ...process.env, RUST_LOG: 'warn' } });
  p.out = ''; p.err = ''; p.code = undefined;
  p.stdout.on('data', d => { p.out += d; });
  p.stderr.on('data', d => { p.err += d; });
  p.on('exit', (c) => { p.code = c; });
  procs.push(p);
  return p;
}
const live = () => svc.list().workers[0];

try {
  // ── Join ──
  const { code } = svc.act({ action: 'code' });
  const j = run(['--config', cfg, 'join', url, code, '--name', 'Real PC', '--work-dir', work]);
  await until(() => j.code !== undefined, 30000);
  ok(j.code === 0 && svc.list().workers.length === 1 && live().name === 'Real PC', 'join: the code works, the PC is listed', j.err + j.out);
  const saved = JSON.parse(readFileSync(cfg, 'utf8'));
  ok(/^cw_w[0-9a-f]{10}\./.test(saved.key || '') && saved.id === live().id, 'join: the key and id are saved in its config');

  // ── Headless ──
  const h = run(['--config', cfg, '--headless']);
  const w = await until(() => { const x = live(); return x.online && x.info ? x : null; }, 30000);
  ok(!!w, 'headless: online', h.err);
  if (w) {
    ok(w.info.cpu && w.info.cpu.threads > 0 && w.info.ramMb > 0 && w.info.os && w.info.workDir, 'real info: CPU, memory, OS, work folder', JSON.stringify(w.info));
    ok(w.labels.some(l => l.startsWith('os:')) && w.labels.some(l => l.startsWith('ram:')) && w.labels.includes('tool:git'), 'labels from what it has (git is on this machine)', w.labels.join(','));
    ok(w.kind === 'headless', 'kind: headless');

    // ── A terminal ──
    if (process.platform !== 'win32') {
      const toUi = [];
      const t = svc.uiTerminals((m) => toUi.push(m));
      t.open({ ref: 'r1', worker: w.id, cols: 100, rows: 30 });
      await sleep(500);
      t.input({ ref: 'r1', data: 'echo hello-$((6*7))\r' });
      const got = await until(() => toUi.filter(m => m.type === 'worker-term-data').map(m => m.data).join('').includes('hello-42'), 15000);
      ok(!!got, 'terminal: a command runs on the PC and its output comes back', JSON.stringify(toUi).slice(0, 300));
      t.input({ ref: 'r1', data: 'exit 5\r' });
      const ex = await until(() => toUi.find(m => m.type === 'worker-term-exit'), 15000);
      ok(ex && ex.code === 5, 'terminal: exit code back', JSON.stringify(ex));
    }

    // ── Pause from the owner ──
    svc.act({ action: 'set', id: w.id, paused: true });
    const pz = await until(() => live().info && live().info.paused, 15000);
    ok(!!pz, 'pause: the owner\'s pause reaches the PC (its info says paused)');
    svc.act({ action: 'set', id: w.id, paused: false });

    // ── Revoke ends it with exit 3 ──
    svc.act({ action: 'revoke', id: w.id });
    await until(() => h.code !== undefined, 20000);
    ok(h.code === 3, 'revoke: the headless worker stops with exit 3', `code ${h.code} ${h.err.slice(-300)}`);
  }

  // ── Embedded (the PC client's way) ──
  const s = svc.act({ action: 'join-self', name: 'Client PC', deviceId: 'dev-client', kind: 'electron', version: '1.21.8', os: process.platform });
  // Its own config folder: the one-worker-per-PC lock lives beside the config
  // file, and without one named it is the person's own (where a worker that
  // really runs on this machine, or another run of this test, holds it).
  const e = run(['--config', join(dir, 'client', 'config.json'), '--embedded', '--server', url, '--key', s.key, '--work-dir', work, '--name', 'Client PC'], { stdin: 'pipe' });
  const online = await until(() => e.out.split('\n').some(l => { try { const j2 = JSON.parse(l); return j2.event === 'status' && j2.online === true; } catch { return false; } }), 30000);
  ok(!!online, 'embedded: JSON status lines on stdout, online', e.out.slice(-300) + e.err.slice(-300));
  ok(!!(await until(() => svc.list().workers.find(x => x.id === s.id && x.online))), 'embedded: listed online on the server');

  // ── Real jobs through the PC client's way (embedded) ──
  if (process.platform !== 'win32') {
    const proj = join(dir, 'proj');
    mkdirSync(join(proj, 'src'), { recursive: true });
    writeFileSync(join(proj, 'hello.txt'), 'hello from the server\n');
    writeFileSync(join(proj, 'src', 'keep.txt'), 'unchanged\n');
    const r = await svc.mcpRun({ alias: 'proj', command: 'cat hello.txt && mkdir -p out && printf abc > out/r.bin && echo "niceness=$(nice)" && echo "job=$CRUNDI_JOB"', artifacts: ['out/*.bin'], waitMinutes: 2 }, { projectPath: proj });
    ok(r.ok && r.state === 'done' && r.exitCode === 0 && r.source === 'copy', 'a real job: a copy of the project, run on the PC, exit 0', JSON.stringify(r).slice(0, 400));
    ok(/hello from the server/.test(r.tail || '') && /niceness=10/.test(r.tail || '') && new RegExp('job=' + r.job).test(r.tail || ''), 'its output: the copied file, low priority (nice 10), CRUNDI_JOB set', r.tail);
    const names = r.artifacts ? execFileSync('tar', ['-tzf', r.artifacts.path], { encoding: 'utf8' }).replace(/\r/g, '') : '';
    ok(r.artifacts && r.artifacts.count === 1 && /out\/r\.bin/.test(names), 'the file it made came back as a .tar.gz', names);
    writeFileSync(join(proj, 'hello.txt'), 'changed\n');
    const r2 = await svc.mcpRun({ alias: 'proj', command: 'cat hello.txt; ls out', waitMinutes: 2 }, { projectPath: proj });
    ok(r2.ok && r2.exitCode === 0 && /changed/.test(r2.tail) && r2.copy && r2.copy.sent === 1 && /r\.bin/.test(r2.tail), 'the second copy sends only the changed file, and what the last job built is still there (the cache)', JSON.stringify(r2.copy) + ' ' + r2.tail);
    const r3 = await svc.mcpRun({ alias: 'proj', command: 'sleep 30', wait: false }, { projectPath: proj });
    await until(() => svc.jobs.get(r3.job)?.state === 'running', 15000);
    await svc.mcpJob({ job: r3.job, action: 'cancel' });
    await until(() => svc.jobs.FINISHED.has(svc.jobs.get(r3.job)?.state), 15000);
    ok(svc.jobs.get(r3.job).state === 'cancelled', 'cancel stops a running job on the PC', svc.jobs.get(r3.job).state);
  }

  // ── A whole chat on the PC (phase 4), through claude-ui ──
  if (process.platform !== 'win32') {
    mkdirSync(realProj, { recursive: true });
    const g = (...a) => execFileSync('git', a, { cwd: realProj, encoding: 'utf8' }).trim();
    g('init', '-q', '-b', 'main');
    writeFileSync(join(realProj, 'hello.txt'), 'hello\n');
    g('add', '.'); g('commit', '-qm', 'first');
    g('remote', 'add', 'origin', fakeGh);
    const head = g('rev-parse', 'HEAD');
    const { createClaudeUiSessions } = await import('../src/claude-ui.js');
    const ui = createClaudeUiSessions({ apiUrl: url, apiKey: 'k-test' });
    ui.setRemote({ launch: (wh, o) => svc.chats.launch(wh, o), status: (wh, id) => svc.chats.status(wh, id) });
    ui.onTurnEnd((id) => svc.chats.onTurnEnd(id));
    const pc = await until(() => { const x = svc.list().workers.find(v => v.id === s.id); return x && x.canRunChats && x.hasClaude ? x : null; }, 20000);
    ok(!!pc, 'chats: the real worker offers chats and finds the fake claude on PATH', JSON.stringify(svc.list().workers.find(v => v.id === s.id)?.info?.tools));
    const c = await ui.create('proj', { where: `worker:${s.id}`, sessionMode: 'new' });
    ok(c.ok, 'chats: a chat starts on the real worker', JSON.stringify(c));
    if (c.ok) {
      await until(() => ui.meta(c.id)?.running && ui.history(c.id).messages.some(m => m.kind === 'notice' && !/Starting/.test(m.text)) || svc.chats.view(c.id)?.state === 'running', 30000);
      ui.sendMessage(c.id, 'do the thing');
      const said = await until(() => (ui.history(c.id)?.messages || []).find(m => m.kind === 'assistant-text' && /tools=/.test(m.text)), 60000);
      ok(!!said, 'chats: the PC\'s claude answers through the link', JSON.stringify((ui.history(c.id)?.messages || []).slice(-4)) + e.err.slice(-500));
      if (said) {
        const n = Number((/tools=(\d+)/.exec(said.text) || [])[1]);
        ok(n > 50, 'chats: its MCP server (crundi-worker mcp) lists the Crundi tools', said.text);
        ok(/board/.test(said.text) && mcpCalls.some(x => x.tool === 'kanban_list' && x.key === 'k-test' && x.args.alias === 'proj'), 'chats: a tool call reaches the server as that chat (project alias, internal key on the server only)', said.text);
        ok(new RegExp(`proj@${c.id}`).test(said.text), 'chats: a git chat runs in its own worktree on the PC (<project>@<chat>)', said.text);
      }
      const wt = join(dir, 'workers', 'worktrees', 'proj', c.id);
      const back = await until(() => svc.chats.view(c.id)?.lastPull, 60000);
      ok(back && back.ok && back.head && existsSync(join(wt, 'from-claude.txt')), 'chats: at the turn end the PC\'s commit comes back into a worktree', JSON.stringify(back));
      if (back && back.ok) {
        const st = execFileSync('git', ['status', '--porcelain'], { cwd: wt, encoding: 'utf8' }).trim();
        ok(st === 'M hello.txt' && readFileSync(join(wt, 'hello.txt'), 'utf8').includes('uncommitted on the PC'), 'chats: and its uncommitted work, uncommitted', st);
        ok(execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: wt, encoding: 'utf8' }).trim() === `pc/client-pc/${c.id.slice(0, 8)}`, 'chats: on branch pc/<pc>/<chat>');
        ok(g('rev-parse', 'HEAD') === head && g('status', '--porcelain') === '', 'chats: the server\'s checkout is untouched');
      }
      // ── chat.sync: the live chat's folder on the PC brought up to a newer server commit, in place ──
      {
        const pcDir = join(work, `proj@${c.id}`);
        // A build cache in the PC's folder (ignored there, as target/ is in real projects).
        const common = execFileSync('git', ['rev-parse', '--git-common-dir'], { cwd: pcDir, encoding: 'utf8' }).trim();
        writeFileSync(join(resolvePathAbs(pcDir, common), 'info', 'exclude'), 'target/\n', { flag: 'a' });
        mkdirSync(join(pcDir, 'target'), { recursive: true });
        writeFileSync(join(pcDir, 'target', 'cache.bin'), 'warm build cache');
        // Bring the PC's own work back first (as the runner does), then commit more on the server.
        execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'stash', '-q', '--include-untracked'], { cwd: pcDir });
        writeFileSync(join(realProj, 'later.txt'), 'the Architect\'s fix\n');
        g('add', '.'); g('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'later on the server');
        const runHead = g('rev-parse', 'HEAD');
        const sy = await svc.workersApi.syncChat(c.id, { cwd: realProj });
        ok(sy.ok && sy.head === runHead, 'sync (real worker): the live chat\'s folder is now at the server\'s newer commit', JSON.stringify(sy) + e.err.slice(-400));
        ok(existsSync(join(pcDir, 'later.txt')) && execFileSync('git', ['rev-parse', 'HEAD'], { cwd: pcDir, encoding: 'utf8' }).trim() === runHead, 'sync (real worker): the commit GitHub never had came over (bundle) and is checked out', existsSync(join(pcDir, 'later.txt')) ? 'file there' : 'no later.txt');
        ok(existsSync(join(pcDir, 'target', 'cache.bin')), 'sync (real worker): the build cache survives (no clean, no new folder)');
        ok(svc.chats.view(c.id)?.state === 'running', 'sync (real worker): its claude keeps running', svc.chats.view(c.id)?.state);
      }
      // ── Bring changes back: look first, leave things behind, cancel (the real worker's part) ──
      {
        const pcDir = join(work, `proj@${c.id}`);
        mkdirSync(join(pcDir, 'big'), { recursive: true });
        writeFileSync(join(pcDir, 'big', 'setup.bin'), ''); truncateSync(join(pcDir, 'big', 'setup.bin'), 100 * 1024 * 1024);   // sparse: never sent
        mkdirSync(join(pcDir, 'web', 'node_modules', 'pkg'), { recursive: true });
        writeFileSync(join(pcDir, 'web', 'node_modules', 'pkg', 'index.js'), 'module.exports = 1;\n');
        writeFileSync(join(pcDir, 'notes.md'), '# kept\n');
        writeFileSync(join(pcDir, 'blob.bin'), randomBytes(3 * 1024 * 1024));   // a few MB that really travel
        // The server keeps the pieces of a pull in its own folder: "nothing left" is seen there.
        const serverTmp = join(dir, 'workers', 'pull-tmp');
        try {
          const pv = await svc.act({ action: 'chat-pull-preview', chat: c.id });
          const rows = (pv.preview && pv.preview.rows) || [];
          const row = (p) => rows.find(x => x.path === p);
          ok(pv.ok && pv.preview.supported === true && !pv.preview.nothing, 'preview (real worker): it says what would come', JSON.stringify(pv).slice(0, 400));
          ok(row('big/setup.bin') && row('big/setup.bin').size === 100 * 1024 * 1024 && row('big/setup.bin').large === true && row('big/setup.bin').ticked === true, 'preview (real worker): the 100 MB file is there, marked large', JSON.stringify(rows));
          ok(row('web/node_modules/') && row('web/node_modules/').cache === true && row('web/node_modules/').files === 1 && row('web/node_modules/').ticked === false, 'preview (real worker): the cache folder is one row, marked, unticked', JSON.stringify(rows));
          ok(row('notes.md') && row('notes.md').status === 'added' && row('blob.bin') && row('blob.bin').size === 3 * 1024 * 1024 && !row('blob.bin').large && !rows.some(x => /^target/.test(x.path)), 'preview (real worker): the other new files with their sizes; nothing git ignores', JSON.stringify(rows.map(x => x.path)));
          const before = JSON.stringify(svc.chats.view(c.id).lastPull) + execFileSync('git', ['status', '--porcelain'], { cwd: wt, encoding: 'utf8' }) + execFileSync('git', ['rev-parse', 'HEAD'], { cwd: wt, encoding: 'utf8' });

          // Cancel as soon as the first piece is here (it says how much is coming; megabytes are still to come).
          let cancelled = null;
          onPullEvent = (p) => { if (!cancelled && p.state === 'running' && p.totalBytes > 0) cancelled = svc.act({ action: 'chat-pull-cancel', chat: c.id }); };
          const s1 = await svc.act({ action: 'chat-pull-start', chat: c.id, leave: ['big/setup.bin'], take: [] });
          const e1 = await until(() => pullEvents.find(p => p.id === s1.pull.id && !['running', 'applying'].includes(p.state)), 60000);
          onPullEvent = null;
          ok(s1.ok && cancelled && cancelled.ok && e1 && e1.state === 'cancelled', 'cancel (real worker): a pull called off mid-way ends as cancelled', JSON.stringify([s1, cancelled, e1]).slice(0, 500));
          const part = pullEvents.find(p => p.id === s1.pull.id && p.totalBytes > 0);
          ok(part && part.state === 'running' && part.totalBytes > 3 * 1024 * 1024 && part.receivedBytes < part.totalBytes && part.files === 2, 'cancel (real worker): it was mid-way (the worker said how much was coming)', JSON.stringify(part));
          await sleep(500);
          ok(readdirSync(serverTmp).length === 0, 'cancel (real worker): no piece is left on the server', readdirSync(serverTmp).join(','));
          ok(JSON.stringify(svc.chats.view(c.id).lastPull) + execFileSync('git', ['status', '--porcelain'], { cwd: wt, encoding: 'utf8' }) + execFileSync('git', ['rev-parse', 'HEAD'], { cwd: wt, encoding: 'utf8' }) === before && !existsSync(join(wt, 'blob.bin')), 'cancel (real worker): the worktree and lastPull are exactly as they were');
          ok(svc.chats.view(c.id)?.state === 'running' && existsSync(join(pcDir, 'blob.bin')), 'cancel (real worker): the chat carries on, the work is still on the PC');

          // Now for real: the big file unticked, the cache left by default.
          const s2 = await svc.act({ action: 'chat-pull-start', chat: c.id, leave: ['big/setup.bin'], take: [] });
          const e2 = await until(() => pullEvents.find(p => p.id === s2.pull.id && !['running', 'applying'].includes(p.state)), 60000);
          ok(e2 && e2.state === 'done' && existsSync(join(wt, 'notes.md')) && statSync(join(wt, 'blob.bin')).size === 3 * 1024 * 1024, 'leave behind (real worker): the ticked files arrive', JSON.stringify(e2).slice(0, 400) + e.err.slice(-300));
          ok(!existsSync(join(wt, 'big')) && !existsSync(join(wt, 'web')), 'leave behind (real worker): the 100 MB file and the cache folder do not');
          ok(statSync(join(pcDir, 'big', 'setup.bin')).size === 100 * 1024 * 1024 && existsSync(join(pcDir, 'web', 'node_modules', 'pkg', 'index.js')), 'leave behind (real worker): they are still on the PC');
          ok(e2 && e2.result && /^Brought back 2 files, 3\.0 MB, to branch pc\/client-pc\//.test(e2.result.text) && e2.result.leftText === 'Left on Client PC: 2 files, 100 MB.', 'leave behind (real worker): ' + (e2 && e2.result && e2.result.text) + ' ' + (e2 && e2.result && e2.result.leftText));
          const pv2 = await svc.act({ action: 'chat-pull-preview', chat: c.id });
          ok(pv2.ok && pv2.preview.rows.find(x => x.path === 'big/setup.bin').ticked === false, 'leave behind (real worker): they show again the next time, the file unticked as it was left');
          ok(readdirSync(serverTmp).length === 0, 'leave behind (real worker): nothing is left in the temp folder', readdirSync(serverTmp).join(','));
        } finally {
          onPullEvent = null;
          rmSync(join(pcDir, 'big'), { recursive: true, force: true });
          rmSync(join(pcDir, 'blob.bin'), { force: true });
        }
      }
      const exited = new Promise((r) => ui.on(c.id, (ev) => { if (ev.type === 'exit') r(true); }));
      ui.close(c.id);
      ok(await Promise.race([exited, sleep(15000).then(() => false)]) || svc.chats.view(c.id)?.state === 'ended', 'chats: closing it ends claude on the PC', JSON.stringify(svc.chats.view(c.id)));
    }
    // ── A PC step on a branch and a base that are not on GitHub ──
    // What failed on a PC on 22 Nov ("the bundle did not hold commit ..."):
    // the PC cloned earlier; GitHub then got a commit the PC never fetched;
    // the base went ahead of GitHub; the run's branch was never there. The
    // server left out of the bundle everything on ITS origin/*, the PC lacked
    // part of that, and git refused the bundle.
    {
      const gh2 = join(dir, 'github-proj2.git');
      const fakeGh2 = 'https://github.com/someone/real-proj2.git';
      const proj2 = join(projectsDir, 'proj2');
      const runWt = join(dir, 'proj2-run');
      mkdirSync(proj2, { recursive: true });
      writeFileSync(gitCfg, `[url "file://${gh2}"]\n\tinsteadOf = ${fakeGh2}\n`, { flag: 'a' });
      const g2 = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
      g2(dir, 'init', '-q', '--bare', '-b', 'main', gh2);
      g2(proj2, 'init', '-q', '-b', 'main');
      g2(proj2, 'remote', 'add', 'origin', fakeGh2);
      const commit = (cwd, name) => { writeFileSync(join(cwd, `${name}.txt`), name + '\n'); g2(cwd, 'add', '.'); g2(cwd, 'commit', '-qm', name); return g2(cwd, 'rev-parse', 'HEAD'); };
      const c1 = commit(proj2, 'c1');
      g2(proj2, 'push', '-q', 'origin', 'main');
      const pcClone = join(work, 'proj2');
      const pcHas = (sha) => { try { execFileSync('git', ['cat-file', '-e', `${sha}^{commit}`], { cwd: pcClone, stdio: 'ignore' }); return true; } catch { return false; } };
      const endChat = async (id) => { const gone = new Promise((r) => ui.on(id, (ev) => { if (ev.type === 'exit') r(true); })); ui.close(id); await Promise.race([gone, sleep(15000)]); };
      // The PC clones now (an earlier chat, at c1), and from then on fetches only the branch it is asked for.
      const early = await ui.create('proj2', { where: `worker:${s.id}`, sessionMode: 'new' });
      if (early.ok) await until(() => ['running', 'ended'].includes(svc.chats.view(early.id)?.state), 60000);
      ok(early.ok && svc.chats.view(early.id)?.state === 'running' && pcHas(c1), 'not on GitHub: first the PC clones the project from GitHub', JSON.stringify(svc.chats.view(early.id)) + e.err.slice(-400));
      if (early.ok) await endChat(early.id);
      // GitHub moves on; the base goes ahead of GitHub; the run's branch (in its own worktree) is not there at all.
      const c2 = commit(proj2, 'c2');
      g2(proj2, 'push', '-q', 'origin', 'main');
      const c3 = commit(proj2, 'c3');
      g2(proj2, 'worktree', 'add', '-q', '-b', 'factory/run1', runWt);
      const c4 = commit(runWt, 'c4');
      ok(g2(proj2, 'rev-parse', 'refs/remotes/origin/main') === c2 && !pcHas(c2) && g2(gh2, 'for-each-ref', 'refs/heads/factory/') === '',
        'not on GitHub: the server knows of a commit on GitHub the PC never fetched, and the run\'s branch is on neither');
      const c2nd = await ui.create('proj2', { where: `worker:${s.id}`, cwd: runWt, sessionMode: 'new' });
      ok(c2nd.ok, 'not on GitHub: the step\'s chat is created', JSON.stringify(c2nd));
      if (c2nd.ok) {
        await until(() => ['running', 'ended'].includes(svc.chats.view(c2nd.id)?.state), 60000);
        const v = svc.chats.view(c2nd.id);
        const errors = (ui.history(c2nd.id)?.messages || []).filter(m => m.kind === 'error').map(m => m.text).join(' | ');
        ok(v && v.state === 'running' && !v.error, 'not on GitHub: the step starts on the real worker', JSON.stringify(v) + ' ' + errors + e.err.slice(-600));
        const pcDir = join(work, `proj2@${c2nd.id}`);
        const head = existsSync(pcDir) ? execFileSync('git', ['rev-parse', 'HEAD'], { cwd: pcDir, encoding: 'utf8' }).trim() : '';
        ok(head === c4 && existsSync(join(pcDir, 'c2.txt')) && existsSync(join(pcDir, 'c3.txt')) && existsSync(join(pcDir, 'c4.txt')),
          'not on GitHub: its folder on the PC is at the run\'s commit, with the base GitHub lacks and what GitHub got after the PC cloned', head);
        ok(pcHas(c2) && pcHas(c3) && pcHas(c4), 'not on GitHub: the bundle brought every commit the PC lacked');
        ok(g2(proj2, 'for-each-ref', 'refs/crundi-tmp/') === '', 'not on GitHub: no temporary ref is left on the server');
        await endChat(c2nd.id);
      }
    }
    // ── A chat on a PC shows an image and offers a file made on the PC ──
    // The tool runs on the server, the file is on the PC. The call used to
    // open that path on the SERVER's disk: nothing there, or another file that
    // happened to have the name. Now the worker sends the file the call names.
    // Once through the PC client's worker (embedded) and once through the
    // standalone one (headless): the same program, started two ways.
    {
      const PNG_PC = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
      // The decoy: a file of the same name in the server's own project folder, with other bytes.
      writeFileSync(join(realProj, 'shot.png'), Buffer.concat([PNG_PC.subarray(0, 16), Buffer.from([0, 0, 0, 9, 0, 0, 0, 9]), PNG_PC.subarray(24)]));
      mkdirSync(join(realProj, 'out'), { recursive: true });
      writeFileSync(join(realProj, 'out', 'report.txt'), 'THE SERVER\'S OWN REPORT\n');
      const endChat = async (id) => { const gone = new Promise((r) => ui.on(id, (ev) => { if (ev.type === 'exit') r(true); })); ui.close(id); await Promise.race([gone, sleep(15000)]); };
      const showsFromPc = async (label, workerId, pcName, workDir, proc) => {
        const c5 = await ui.create('proj', { where: `worker:${workerId}`, sessionMode: 'new' });
        ok(c5.ok, `${label}: a chat starts`, JSON.stringify(c5));
        if (!c5.ok) return;
        await until(() => ['running', 'ended'].includes(svc.chats.view(c5.id)?.state), 60000);
        const before = mcpCalls.length;
        ui.sendMessage(c5.id, 'show what you made');
        const said = await until(() => (ui.history(c5.id)?.messages || []).find(m => m.kind === 'assistant-text' && /^shown=/.test(m.text)), 90000);
        ok(!!said, `${label}: the PC's claude called the tools and got answers`, JSON.stringify((ui.history(c5.id)?.messages || []).slice(-3)) + proc.err.slice(-500));
        if (said) {
          const [img, file, missing] = JSON.parse(said.text.slice(6)).map((t) => { try { return JSON.parse(t); } catch { return { text: t }; } });
          const calls = mcpCalls.slice(before);
          const media = join(dir, 'data', 'chat-media', c5.id);
          const pcDir = join(workDir, `proj@${c5.id}`);
          ok(img.ok && img.shown === 1 && img.items[0].w === 1 && img.items[0].h === 1 && readFileSync(join(media, img.items[0].name)).equals(PNG_PC),
            `${label}: show_image shows the picture made on the PC (a relative path, in the chat's folder there)`, JSON.stringify(img));
          ok(!readFileSync(join(realProj, 'shot.png')).equals(PNG_PC) && readFileSync(join(pcDir, 'shot.png')).equals(PNG_PC), `${label}: not the server's file of the same name, which is as it was`);
          const dl = file.ok ? chatMedia.locateFile(c5.id, file.items[0].id) : null;
          ok(file.ok && file.items[0].filename === 'report.txt' && dl && dl.name === 'report.txt' && readFileSync(dl.file, 'utf8') === 'made on the PC by claude\n',
            `${label}: show_file offers the file made on the PC, under its own name`, JSON.stringify(file) + JSON.stringify(dl));
          const given = calls.filter(x => /^show_/.test(x.tool)).map(x => x.args.path);
          ok(given.length === 2 && given.every(p => p.startsWith(join(media, 'pc'))) && dl && dl.file.startsWith(join(media, 'pc')),
            `${label}: the tools were given copies kept with the chat's media, never the path as the PC named it`, given.join(' | '));
          ok(/not-made\.txt does not exist on /.test(missing.text || '') && (missing.text || '').includes(pcName) && (missing.text || '').includes(pcDir) && calls.filter(x => x.tool === 'show_file').length === 1,
            `${label}: a file that is not there on the PC is an error naming it and the PC; that call never ran`, JSON.stringify(missing));
          let slots = []; try { slots = (await import('node:fs')).readdirSync(join(media, 'pc')); } catch { /* none */ }
          ok(slots.length === 1, `${label}: only the offered file's copy is kept (the picture's went when the tool had taken its own)`, slots.join());
        }
        await endChat(c5.id);
      };
      await showsFromPc('embedded worker', s.id, 'Client PC', work, e);

      // The standalone worker: joined with a code, run headless.
      const cfg2 = join(dir, 'config2.json'), work2 = join(dir, 'work2');
      const { code: code2 } = svc.act({ action: 'code' });
      const j2 = run(['--config', cfg2, 'join', url, code2, '--name', 'Headless PC', '--work-dir', work2]);
      await until(() => j2.code !== undefined, 30000);
      const h2 = run(['--config', cfg2, '--headless']);
      const hw = await until(() => svc.list().workers.find(v => v.name === 'Headless PC' && v.online && v.canRunChats && v.hasClaude), 30000);
      ok(j2.code === 0 && !!hw && hw.kind === 'headless', 'headless worker: joined, online, offers chats', j2.err + h2.err.slice(-300));
      if (hw) {
        await showsFromPc('headless worker', hw.id, 'Headless PC', work2, h2);
        svc.act({ action: 'revoke', id: hw.id });
        await until(() => h2.code !== undefined, 20000);
      }
    }

    // ── A project without git: a file the server cannot read, and a copy that cannot be made ──
    // One file only root could read made the copy for a chat fail after ten
    // minutes of sending; the PC was never told and sat out its own ten
    // minutes, to report "no chat.files from the server for 10 minutes".
    if (!(process.getuid && process.getuid() === 0)) {
      const { chmodSync } = await import('node:fs');
      const locked = [];
      const deny = (p) => { chmodSync(p, 0o000); locked.push(p); };
      const endChat = async (id) => { const gone = new Promise((r) => ui.on(id, (ev) => { if (ev.type === 'exit') r(true); })); ui.close(id); await Promise.race([gone, sleep(15000)]); };
      try {
        const cp = join(projectsDir, 'cplain');
        mkdirSync(join(cp, 'data'), { recursive: true });
        writeFileSync(join(cp, 'notes.txt'), 'notes\n');
        writeFileSync(join(cp, 'data', 'after.txt'), 'after the unreadable one\n');
        writeFileSync(join(cp, 'data', 'RustDesk.toml'), 'key = 1\n');
        deny(join(cp, 'data', 'RustDesk.toml'));
        const c3 = await ui.create('cplain', { where: `worker:${s.id}`, sessionMode: 'new' });
        ok(c3.ok, 'unreadable file: the chat is created', JSON.stringify(c3));
        if (c3.ok) {
          await until(() => ['running', 'ended'].includes(svc.chats.view(c3.id)?.state), 60000);
          const v = svc.chats.view(c3.id);
          const msgs = ui.history(c3.id)?.messages || [];
          ok(v && v.state === 'running' && v.source === 'copy', 'unreadable file: the copy completes and the chat starts on the real worker', JSON.stringify(v) + e.err.slice(-400));
          const pcDir = join(work, `cplain@copy-${c3.id}`);
          ok(existsSync(join(pcDir, 'notes.txt')) && readFileSync(join(pcDir, 'data', 'after.txt'), 'utf8') === 'after the unreadable one\n' && !existsSync(join(pcDir, 'data', 'RustDesk.toml')),
            'unreadable file: the PC has the rest of the project, and not that file');
          ok(msgs.some(m => m.kind === 'notice' && m.text === 'Not copied to Client PC: data/RustDesk.toml (permission denied).'), 'unreadable file: the chat says which file was not copied, and why',
            msgs.map(m => `${m.kind}:${m.text}`).join(' | '));
          ok(!msgs.some(m => m.kind === 'error'), 'unreadable file: and shows no error');
          await endChat(c3.id);
        }

        // The whole folder cannot be read: there is no copy to make.
        const bad = join(projectsDir, 'cbroken');
        mkdirSync(bad, { recursive: true });
        writeFileSync(join(bad, 'x.txt'), 'x\n');
        deny(bad);
        const t0 = Date.now();
        const c4 = await ui.create('cbroken', { where: `worker:${s.id}`, sessionMode: 'new' });
        ok(c4.ok, 'failing copy: the chat is created', JSON.stringify(c4));
        if (c4.ok) {
          await until(() => svc.chats.view(c4.id)?.state === 'ended', 30000);
          const took = Date.now() - t0;
          const v = svc.chats.view(c4.id);
          const errors = (ui.history(c4.id)?.messages || []).filter(m => m.kind === 'error').map(m => m.text);
          ok(v && v.state === 'ended' && took < 120000, `failing copy: the chat ends at once (${took} ms), not after the PC's ten-minute wait`, JSON.stringify(v));
          ok(/Could not copy the project to Client PC: the project folder .*cbroken cannot be read \(permission denied\)/.test(v?.error || '') && errors.some(t => /cannot be read \(permission denied\)/.test(t)),
            'failing copy: with the real reason, in the chat', `${v?.error} | ${errors.join(' | ')}`);
          // The PC let go of it too (it was told why), so nothing is left waiting there.
          await sleep(500);
          ok(!existsSync(join(work, `cbroken@copy-${c4.id}`, 'x.txt')), 'failing copy: nothing was unpacked on the PC');
          ui.close(c4.id);
        }
      } finally {
        for (const p of locked.reverse()) { try { chmodSync(p, 0o755); } catch { /* gone */ } }
      }
    } else console.log('SKIP  the unreadable-file cases cannot run as root');

    // ── What Crundi keeps on the PC, and cleaning it up (worker storage) ──
    {
      endChatFor = (chat) => { ui.close(chat); };
      const idle = () => until(() => { const x = svc.storage.status(s.id); return !(x.scan && x.scan.state === 'running') && !(x.clean && x.clean.state === 'running'); }, 60000);
      const scanNow = async () => {
        await idle();
        const r = svc.act({ action: 'worker-storage', id: s.id });
        if (!r.started) return null;
        const done = await until(() => { const x = svc.storage.status(s.id); return x.scan && x.scan.req === r.scan.req && x.scan.state !== 'running' ? x : null; }, 60000);
        return done && done.scan.state === 'done' ? done.report : null;
      };
      const cleanNow = async (body) => {
        await idle();
        const r = await svc.act({ action: 'worker-storage-clean', id: s.id, ...body });
        if (!r.ok) return { results: [], error: r.error };
        const d = await until(() => { const x = svc.storage.status(s.id); return x.clean && x.clean.req === r.clean.req && x.clean.state !== 'running' ? x.clean : null; }, 60000);
        await idle();   // the report that follows a cleanup by itself
        return d || { results: [], error: 'no answer' };
      };
      // The lengths of the files in a folder, links not followed: what the worker says it measures.
      const sizeOf = (p) => { let n = 0; for (const en of readdirSync(p, { withFileTypes: true })) { const f = join(p, en.name); if (en.isSymbolicLink()) continue; if (en.isDirectory()) n += sizeOf(f); else if (en.isFile()) n += statSync(f).size; } return n; };
      const endChat = async (id) => { const gone = new Promise((r) => ui.on(id, (ev) => { if (ev.type === 'exit') r(true); })); ui.close(id); await Promise.race([gone, sleep(15000)]); await until(() => svc.chats.view(id)?.state === 'ended', 15000); };
      const turn = async (id) => {
        const before = svc.chats.view(id)?.lastPull?.at || '';
        const n = (ui.history(id)?.messages || []).filter(m => m.kind === 'assistant-text').length;
        ui.sendMessage(id, 'do the thing');
        await until(() => (ui.history(id)?.messages || []).filter(m => m.kind === 'assistant-text').length > n, 60000);
        return until(() => { const lp = svc.chats.view(id)?.lastPull; return lp && lp.at !== before ? lp : null; }, 60000);
      };
      const inClone = (...a) => execFileSync('git', a, { cwd: join(work, 'proj'), encoding: 'utf8' }).trim();
      const rowOf = (rep, id) => (rep ? rep.copies.find(x => x.id === id) : null);

      // A chat on the PC, its work brought back at the turn's end, still running.
      const a = await ui.create('proj', { where: `worker:${s.id}`, sessionMode: 'new' });
      ok(a.ok, 'storage (real worker): a chat starts', JSON.stringify(a));
      await until(() => svc.chats.view(a.id)?.state === 'running', 60000);
      const noteOf = (id) => { try { return JSON.parse(readFileSync(join(work, '.crundi-chats', `${id}.pulled.json`), 'utf8')); } catch { return null; } };
      const monthAgo = new Date(Date.now() - 30 * 86400000);
      const startNote = noteOf(a.id);
      ok(startNote && startNote.start === true && /^[0-9a-f]+-[0-9a-f]{32}$/.test(startNote.print || ''), 'storage (real worker): the state of a chat\'s folder is noted when it is made', JSON.stringify(startNote));
      const pulledA = await turn(a.id);
      const dirA = join(work, `proj@${a.id}`);
      const idA = `chat:${a.id}`;
      const rep1 = await scanNow();
      const rowA = rowOf(rep1, idA);
      ok(rep1 && rep1.sizes === 'length' && rep1.disk.free > 0 && rep1.disk.total >= rep1.disk.free && rep1.partial === false && rep1.workDir === work, 'storage (real worker): a report, with the disk\'s free space and that sizes are file lengths', JSON.stringify(rep1).slice(0, 300));
      ok(rowA && rowA.kind === 'chat' && rowA.source === 'git' && rowA.project === 'proj' && rowA.folder === `proj@${a.id}` && rowA.bytes > 0 && rowA.bytes === sizeOf(dirA),
        `storage (real worker): the chat's folder is in the report with its size (${rowA && rowA.bytes} bytes, ${rowA && rowA.files} files)`, JSON.stringify(rowA) + ' on disk ' + sizeOf(dirA));
      ok(rowA && rowA.inUse === true && rowA.state === 'running' && rowA.known === true && pulledA && pulledA.ok && rowA.lastPull && rowA.lastPull.ok === true && rowA.work === 'no',
        'storage (real worker): it is in use, its chat is running, and its work was brought back (nothing changed since)', JSON.stringify(rowA));
      ok(rowOf(rep1, 'clone:proj') && rowOf(rep1, 'clone:proj').inUse === true && rowOf(rep1, 'clone:proj').chats >= 1, 'storage (real worker): the shared clone that chat is a worktree of is in use too', JSON.stringify(rowOf(rep1, 'clone:proj')));
      ok(rep1 && rep1.total >= rep1.copies.reduce((n, x) => n + x.bytes, 0) && Array.isArray(rep1.temp), 'storage (real worker): the total covers every copy and the worker\'s own files');

      // While it runs: refused, nothing touched.
      const r1 = await cleanNow({ copies: [idA] });
      ok(r1.results.length === 1 && r1.results[0].refused === 'in-use' && r1.results[0].freed === 0 && existsSync(join(dirA, 'from-claude.txt')) && svc.chats.view(a.id)?.state === 'running',
        'storage (real worker): cleaning it while it runs is refused, and it keeps running', JSON.stringify(r1));
      const c1 = await cleanNow({ caches: { copies: [idA] } });
      ok(c1.results.length === 1 && c1.results[0].refused === 'in-use', 'storage (real worker): so is clearing the caches inside it', JSON.stringify(c1));

      // Ended, with something made after its work was last brought back.
      await endChat(a.id);
      writeFileSync(join(dirA, 'late.txt'), 'made after the last pull\n');
      utimesSync(join(dirA, 'late.txt'), monthAgo, monthAgo);   // as a file from an archive arrives: with an old date
      const rep2 = await scanNow();
      const rowA2 = rowOf(rep2, idA);
      ok(rowA2 && rowA2.inUse === false && rowA2.state === 'over' && rowA2.work === 'yes' && /changed, added or removed since the server last took its work in/.test(rowA2.why || ''), 'storage (real worker): ended, with a file made since the last pull (dated a month ago): it holds work that was not brought back', JSON.stringify(rowA2));
      const r2 = await cleanNow({ copies: [idA] });
      ok(r2.results[0] && r2.results[0].refused === 'work' && existsSync(join(dirA, 'late.txt')), 'storage (real worker): not confirmed: refused, the work is still there', JSON.stringify(r2));
      const r2b = await cleanNow({ stale: { finished: true } });
      ok(r2b.results.some(x => x.id === idA && x.refused === 'work') && existsSync(join(dirA, 'late.txt')), 'storage (real worker): "everything finished" leaves it too, and says so', JSON.stringify(r2b.results.filter(x => x.id === idA)));
      ok(r2b.results.some(x => x.action === 'delete' && x.ok) && r2b.results.every(x => x.ok || ['work', 'work-unknown'].includes(x.refused)),
        `storage (real worker): and removes the folders of the earlier chats that are over and hold no work (${r2b.results.filter(x => x.ok).length} removed, ${r2b.results.filter(x => !x.ok).length} left because of work)`, JSON.stringify(r2b.results));
      const r3 = await cleanNow({ copies: [idA], confirm: [idA] });
      ok(r3.results[0] && r3.results[0].ok === true && r3.results[0].freed >= rowA2.bytes && !existsSync(dirA), `storage (real worker): confirmed by name: it goes, work and all (${r3.results[0] && r3.results[0].freed} bytes freed)`, JSON.stringify(r3));
      ok(!inClone('worktree', 'list').includes(a.id) && inClone('branch', '--list', `pc/${a.id}`) === '' && !existsSync(join(work, '.crundi-chats', `${a.id}.json`)), 'storage (real worker): git on the PC no longer knows that worktree or its branch, and the chat\'s records there are gone');
      ok(!!svc.chats.view(a.id)?.folderRemovedAt, 'storage (real worker): the server\'s record of the chat says its folder was removed', JSON.stringify(svc.chats.view(a.id)));
      const rep3 = await scanNow();
      ok(rep3 && !rowOf(rep3, idA) && rep3.total <= rep2.total - rowA2.bytes, `storage (real worker): the next report no longer lists it, and the space is back (${rep2.total} to ${rep3 && rep3.total} bytes)`, JSON.stringify(rep3).slice(0, 300));

      // "Brought back" means the server has it: the PC notes a pull only when the server says it took it in.
      {
        const f = await ui.create('proj', { where: `worker:${s.id}`, sessionMode: 'new' });
        await until(() => svc.chats.view(f.id)?.state === 'running', 60000);
        await turn(f.id);
        const dirF = join(work, `proj@${f.id}`), idF = `chat:${f.id}`;
        const n1 = await until(() => { const n = noteOf(f.id); return n && !n.start ? n : null; }, 15000);
        ok(n1 && n1.print && n1.left === 0 && n1.head === svc.chats.view(f.id).lastPull.head, 'storage (real worker): once the server has put a pull in place, the PC notes that state of the folder', JSON.stringify([n1, svc.chats.view(f.id).lastPull]));
        // New work, then a run's pull that the server cannot put in place (its worktree is not there).
        writeFileSync(join(dirF, 'only-on-pc.txt'), 'the only copy\n');
        utimesSync(join(dirF, 'only-on-pc.txt'), monthAgo, monthAgo);
        const lost = await svc.chats.pull(f.id, { intoWorktree: join(dir, 'no-such-worktree'), branch: 'factory/none' });
        await sleep(400);
        ok(lost.ok === false && JSON.stringify(noteOf(f.id)) === JSON.stringify(n1) && svc.chats.view(f.id).lastPull.ok === true, 'storage (real worker): a pull that was sent but not put in place leaves the PC\'s note as it was (the server\'s last pull still reads ok)', JSON.stringify([lost, noteOf(f.id)]));
        await endChat(f.id);
        const rowF = rowOf(await scanNow(), idF);
        ok(rowF && rowF.work === 'yes' && rowF.inUse === false, 'storage (real worker): so the folder still holds work', JSON.stringify(rowF));
        const rF = await cleanNow({ stale: { finished: true } });
        ok(rF.results.some(x => x.id === idF && x.refused === 'work') && readFileSync(join(dirF, 'only-on-pc.txt'), 'utf8') === 'the only copy\n', 'storage (real worker): "everything finished" refuses it, and the only copy of the file is still there', JSON.stringify(rF.results.filter(x => x.id === idF)));
        // Brought back for real: now the server has it, the PC knows, and the folder may go.
        const got = await svc.chats.pull(f.id);
        const n2 = await until(() => { const n = noteOf(f.id); return n && n.print !== n1.print ? n : null; }, 15000);
        const rowF2 = rowOf(await scanNow(), idF);
        ok(got.ok && n2 && rowF2 && rowF2.work === 'no' && existsSync(join(got.worktree, 'only-on-pc.txt')), 'storage (real worker): brought back for real: the file is on the server, and the folder holds no work', JSON.stringify([got, rowF2]));
        const rF2 = await cleanNow({ stale: { finished: true } });
        ok(rF2.results.some(x => x.id === idF && x.ok) && !existsSync(dirF), 'storage (real worker): then "everything finished" removes it', JSON.stringify(rF2.results.filter(x => x.id === idF)));
      }
      // A folder of a chat the server has no record of: the PC sees no work in it, the server cannot vouch for it.
      {
        const ghost = '0123456789abcdef', ghostDir = join(work, `ghostproj@copy-${ghost}`), text = 'made by a chat the server forgot\n';
        mkdirSync(ghostDir, { recursive: true });
        writeFileSync(join(ghostDir, 'kept.txt'), text);
        writeFileSync(join(work, '.crundi-chats', `${ghost}.json`), JSON.stringify({ project: 'ghostproj', source: 'copy', dir: ghostDir }));
        writeFileSync(join(work, '.crundi-chats', `${ghost}.base.json`), JSON.stringify({ 'kept.txt': [Buffer.byteLength(text), createHash('sha256').update(text).digest('hex')] }));
        const g = rowOf(await scanNow(), `chat:${ghost}`);
        ok(g && g.known === false && g.work === 'unknown' && g.state === 'unknown', 'storage (real worker): a folder of a chat the server has no record of is shown as such', JSON.stringify(g));
        for (const [how, body] of [['named', { copies: [`chat:${ghost}`] }], ['older than N days', { stale: { days: 0.000001 } }]]) {
          const r = await cleanNow(body);
          ok(r.results.some(x => x.id === `chat:${ghost}` && x.refused === 'work-unknown') && existsSync(join(ghostDir, 'kept.txt')), `storage (real worker): ${how}, not confirmed: it is refused (work unknown) and stays`, JSON.stringify(r.results.filter(x => x.id === `chat:${ghost}`)));
        }
        const r = await cleanNow({ copies: [`chat:${ghost}`], confirm: [`chat:${ghost}`] });
        ok(r.results[0] && r.results[0].ok && !existsSync(ghostDir), 'storage (real worker): confirmed by name, it goes', JSON.stringify(r.results));
      }

      // A chat whose work is here: removed without asking twice, and started again afterwards.
      const b = await ui.create('proj', { where: `worker:${s.id}`, sessionMode: 'new' });
      await until(() => svc.chats.view(b.id)?.state === 'running', 60000);
      const pulledB = await turn(b.id);
      const dirB = join(work, `proj@${b.id}`);
      const idB = `chat:${b.id}`;
      const firstBranch = svc.chats.view(b.id)?.branch || '';
      const firstHead = pulledB && pulledB.head;
      await endChat(b.id);
      const rep4 = await scanNow();
      const rowB = rowOf(rep4, idB);
      ok(rowB && rowB.work === 'no' && rowB.inUse === false && rowB.lastPull && rowB.lastPull.ok === true, 'storage (real worker): a chat that ended after its work was brought back holds none', JSON.stringify(rowB));
      const r4 = await cleanNow({ copies: [idB] });
      ok(r4.results[0] && r4.results[0].ok === true && r4.results[0].freed >= rowB.bytes && !existsSync(dirB), 'storage (real worker): it is cleaned without a confirmation', JSON.stringify(r4));
      ok(r4.disk && r4.disk.free > 0 && r4.freed === r4.results[0].freed, 'storage (real worker): the answer says what was freed and the disk\'s free space afterwards', JSON.stringify(r4).slice(0, 300));
      const rep5 = await scanNow();
      ok(rep5 && !rowOf(rep5, idB) && rep5.total <= rep4.total - rowB.bytes, `storage (real worker): the space is back (${rep4.total} to ${rep5 && rep5.total} bytes)`);
      // Started again: the PC makes its folder anew, the chat is told, and its work comes back beside the earlier work.
      const again = await ui.create('proj', { id: b.id, where: `worker:${s.id}`, sessionMode: 'new' });
      await until(() => ['running', 'ended'].includes(svc.chats.view(b.id)?.state) && svc.chats.live(b.id), 60000);
      await until(() => svc.chats.view(b.id)?.state === 'running', 60000);
      const vb = svc.chats.view(b.id);
      ok(again.ok && again.id === b.id && vb.state === 'running' && !vb.folderRemovedAt && existsSync(join(dirB, 'hello.txt')) && !existsSync(join(dirB, 'from-claude.txt')),
        'storage (real worker): started again after its folder was cleaned: the PC makes the folder anew (from the project as it is now) and the chat runs', JSON.stringify(vb) + e.err.slice(-300));
      const told = (ui.history(b.id)?.messages || []).filter(m => m.kind === 'notice').map(m => m.text);
      ok(told.some(t => /folder on Client PC was removed \(/.test(t) && t.includes(firstBranch)), 'storage (real worker): the chat says its folder was removed, and where the earlier work is', told.join(' | '));
      const pulledB2 = await turn(b.id);
      const vb2 = svc.chats.view(b.id);
      ok(pulledB2 && pulledB2.ok && vb2.branch === `${firstBranch}-2` && firstBranch !== '' && execFileSync('git', ['rev-parse', firstBranch], { cwd: realProj, encoding: 'utf8' }).trim() === firstHead,
        'storage (real worker): its new work comes back on its own branch; what was brought back before is untouched', JSON.stringify([pulledB2, vb2.branch, firstBranch]));
      // Confirmed by name while it runs: the chat is ended first, properly, and then its folder goes.
      // "At once" is shown by what is true when the answer is here, not by a clock: the cleanup is
      // under way with nothing done yet, and the chat it must end first is still there.
      const t0 = Date.now();
      const asked = await svc.act({ action: 'worker-storage-clean', id: s.id, copies: [idB], confirm: [idB] });
      const answeredIn = Date.now() - t0;
      // (Copied now: the answer and the status share their list of results with the cleanup as it goes on.)
      const atAnswer = JSON.parse(JSON.stringify({ live: !!svc.chats.live(b.id), chat: svc.chats.view(b.id)?.state, folder: existsSync(dirB), clean: svc.storage.status(s.id).clean, answer: asked.clean }));
      const r5 = await until(() => { const x = svc.storage.status(s.id); return x.clean && asked.clean && x.clean.req === asked.clean.req && x.clean.state !== 'running' ? x.clean : null; }, 60000);
      await idle();
      ok(asked.ok && asked.started && JSON.stringify(asked.ending) === JSON.stringify([b.id]) && atAnswer.answer.state === 'running' && atAnswer.answer.results.length === 0
        && atAnswer.live === true && atAnswer.chat === 'running' && atAnswer.folder === true && atAnswer.clean.state === 'running' && atAnswer.clean.results.length === 0,
        `storage (real worker): a confirmed cleanup of a running chat answers before anything is done (${answeredIn} ms): the cleanup is running with no result, the chat it names is still live, its folder is there`, JSON.stringify(atAnswer));
      ok(r5 && r5.results[0] && r5.results[0].ok === true && !existsSync(dirB) && svc.chats.view(b.id)?.state === 'ended' && !svc.chats.live(b.id) && !!svc.chats.view(b.id)?.folderRemovedAt,
        'storage (real worker): the chat is ended first (the server\'s record says it ended), then its folder goes', JSON.stringify(r5) + JSON.stringify(svc.chats.view(b.id)));

      // Everything finished, and the caches: each answered for; nothing in use, nothing with work.
      const rep6 = await scanNow();
      const all = await cleanNow({ stale: { finished: true }, caches: { all: true, own: true } });
      const leftWithWork = all.results.filter(x => x.action === 'delete' && !x.ok);
      ok(leftWithWork.every(x => ['work', 'work-unknown'].includes(x.refused)) && all.results.some(x => x.action === 'temp'),
        `storage (real worker): "everything finished": ended chats' folders removed (${all.results.filter(x => x.action === 'delete' && x.ok).length}), those with work left (${leftWithWork.length})`, JSON.stringify(all.results));
      ok(all.results.some(x => x.id === `chat:${c.id}` && x.refused === 'work') && existsSync(join(work, `proj@${c.id}`)), 'storage (real worker): the chat that left files on the PC when its work was brought back is one of those left', JSON.stringify(all.results.filter(x => x.id === `chat:${c.id}`)));
      const rep7 = await scanNow();
      ok(rep7 && rep6 && rep7.total <= rep6.total && rep7.copies.every(x => x.kind !== 'chat' || x.work !== 'no' || x.inUse), 'storage (real worker): afterwards the only chat folders left are those with work', JSON.stringify(rep7 && rep7.copies.map(x => [x.id, x.work, x.inUse])));
      // The jobs' copy: the server forgets what it had copied there.
      if (rowOf(rep7, 'jobs:proj')) {
        const had = svc.jobs.copiedTo(s.id, 'proj');
        const rj = await cleanNow({ copies: ['jobs:proj'] });
        ok(had > 0 && rj.results[0] && rj.results[0].ok && !existsSync(join(work, 'proj@copy')) && svc.jobs.copiedTo(s.id, 'proj') === 0, 'storage (real worker): the jobs\' copy goes, and the server no longer counts files as copied there', JSON.stringify(rj) + ' had ' + had);
      } else ok(false, 'storage (real worker): the jobs\' copy is in the report', JSON.stringify(rep7 && rep7.copies.map(x => x.id)));
      // A crafted id is no path.
      const bad = await cleanNow({ copies: ['chat:../../outside', '../proj', 'clone:..'], confirm: ['chat:../../outside', '../proj', 'clone:..'] });
      ok(bad.results.length === 3 && bad.results.every(x => x.refused === 'not-found') && existsSync(realProj), 'storage (real worker): an id that is not one of its copies is refused, whatever it looks like', JSON.stringify(bad));
      endChatFor = null;
    }
    // ── A tool's answer names a file on the server: the real worker takes it; a widget's folder comes up from the PC ──
    {
      const idle = () => until(() => { const x = svc.storage.status(s.id); return !(x.scan && x.scan.state === 'running') && !(x.clean && x.clean.state === 'running'); }, 60000);
      const c6 = await ui.create('proj', { where: `worker:${s.id}`, sessionMode: 'new' });
      ok(c6.ok && (svc.list().workers.find(v => v.id === s.id) || {}).online === true, 'given files (real worker): a chat starts on the PC', JSON.stringify(c6));
      await until(() => ['running', 'ended'].includes(svc.chats.view(c6.id)?.state), 60000);
      const before = mcpCalls.length;
      ui.sendMessage(c6.id, 'fetch what the server has');
      const said = await until(() => (ui.history(c6.id)?.messages || []).find(m => m.kind === 'assistant-text' && /^fetched=/.test(m.text)), 90000);
      ok(!!said, 'given files (real worker): the PC\'s claude called the tools and got answers', JSON.stringify((ui.history(c6.id)?.messages || []).slice(-3)) + e.err.slice(-500));
      if (said) {
        const got = JSON.parse(said.text.slice(8));
        const [mg, ml, wr] = got.r.map((t) => { try { return JSON.parse(t); } catch { return { text: t }; } });
        const files = join(work, '.crundi-chats', `${c6.id}.files`);
        const where = (mg.item && mg.item.path) || '';
        ok(mg.ok && where.startsWith(files + '/') && where.endsWith('/server note.txt') && mg.item.onPc === 'Client PC' && !JSON.stringify(mg).includes(serverNote),
          'media_get (real worker): the answer names the file on the PC, beside the chat\'s folder, and no path of the server\'s', JSON.stringify(mg));
        ok(got.read === NOTE_TEXT && existsSync(where) && readFileSync(where, 'utf8') === NOTE_TEXT && !where.startsWith(join(work, `proj@${c6.id}`)),
          'the PC\'s claude opened it there with its own file tools: the server\'s bytes, whole', String(got.read).slice(0, 80));
        ok(ml.ok && ml.items.length === 1 && !('path' in ml.items[0]) && /media_get/.test(ml.note || ''), 'media_list (real worker): no path, and it says media_get brings one', JSON.stringify(ml));
        const call = mcpCalls.slice(before).find(x => x.tool === 'widget_render');
        ok(wr.ok && wr.sawFromPc === '<b>written on the PC</b>' && wr.sourceDir === '.crundi/widgets/real-widget' && call && String(call.args.pcSource).startsWith(join(dir, 'data', 'chat-media', c6.id, 'pc')) && !existsSync(call.args.pcSource),
          'widget_render (real worker): the tool was given the folder the chat wrote on the PC, and the answer names that folder as the chat has it', JSON.stringify(wr) + ' ' + (call && call.args.pcSource));
        // In the PC's storage figures with the chat's copy, never "work not brought back", and gone with the folder.
        const gone = new Promise((r) => ui.on(c6.id, (ev) => { if (ev.type === 'exit') r(true); }));
        ui.close(c6.id); await Promise.race([gone, sleep(15000)]);
        await until(() => svc.chats.view(c6.id)?.state === 'ended', 15000);
        const pulled = await svc.chats.pull(c6.id);
        await idle();
        const r1 = svc.act({ action: 'worker-storage', id: s.id });
        const rep = await until(() => { const x = svc.storage.status(s.id); return x.scan && r1.scan && x.scan.req === r1.scan.req && x.scan.state !== 'running' ? x.report : null; }, 60000);
        const row = rep && rep.copies.find(x => x.id === `chat:${c6.id}`);
        ok(pulled.ok && row && row.given === NOTE_TEXT.length && row.bytes >= row.given && row.work === 'no',
          'storage (real worker): what the server sent is counted with the chat\'s copy, and is not work that was not brought back', JSON.stringify({ pulled: pulled.ok, row }));
        const wt = pulled.worktree || '';
        ok(!!wt && existsSync(join(wt, '.crundi', 'widgets', 'real-widget', 'index.html')) && !existsSync(join(wt, 'server note.txt')) && !existsSync(join(wt, '.crundi-chats')),
          'what came back with the chat\'s work is what the chat made (its widget), not the file the server sent it', wt);
        await idle();
        const r2 = await svc.act({ action: 'worker-storage-clean', id: s.id, copies: [`chat:${c6.id}`] });
        const d = r2.ok ? await until(() => { const x = svc.storage.status(s.id); return x.clean && x.clean.req === r2.clean.req && x.clean.state !== 'running' ? x.clean : null; }, 60000) : null;
        const res = d && d.results.find(x => x.id === `chat:${c6.id}`);
        ok(res && res.ok && res.freed >= NOTE_TEXT.length && !existsSync(files) && !existsSync(join(work, `proj@${c6.id}`)), 'cleanup (real worker): the chat\'s folder goes without confirming, and what it was sent goes with it', JSON.stringify(res || r2));
        await idle();
      }
    }
    ui.closeAll();

    // ── An Empty Shell on the PC (terminal mode), in a real pseudo-terminal ──
    const tid = 'f' + Date.now().toString(16).padStart(15, '0');
    let t = null, tErr = '';
    try { t = await svc.chats.launchPty(`worker:${s.id}`, { chatId: tid, project: 'proj', cwd: realProj, command: 'shell', cols: 100, rows: 30 }); } catch (err) { tErr = err.message; }
    ok(!!t, 'shell on the PC: a terminal opens on the real worker', tErr);
    if (t) {
      let screen = ''; let exited = null;
      t.onData((d) => { screen += d; });
      t.onExit((x) => { exited = x; });
      await sleep(800);
      t.write('echo cols=$(tput cols 2>/dev/null || stty size | cut -d" " -f2) pwd=$(pwd) tty=$(test -t 0 && echo yes)\r');
      const seen = await until(() => /cols=100 pwd=\S*proj@/.test(screen) && /tty=yes/.test(screen), 15000);
      ok(!!seen, 'shell on the PC: a real tty, 100 columns, in the project\'s folder there', screen.slice(-400));
      t.resize(120, 40);
      await sleep(400);
      t.write('echo resized=$(tput cols 2>/dev/null || stty size | cut -d" " -f2)\r');
      ok(!!(await until(() => /resized=120/.test(screen), 15000)), 'shell on the PC: resize reaches it', screen.slice(-300));
      t.write('exit 4\r');
      await until(() => exited, 15000);
      ok(exited && exited.exitCode === 4, 'shell on the PC: its exit code comes back', JSON.stringify(exited));
    }
  }

  e.stdin.end();
  await until(() => e.code !== undefined, 15000);
  ok(e.code === 0, 'embedded: stdin closing ends it (exit 0)', `code ${e.code}`);
} finally {
  for (const p of procs) if (p.code === undefined) { try { p.kill(); } catch { /* gone */ } }
  svc.dispose();
  server.close();
  await sleep(200);
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* temp */ }
}
console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
