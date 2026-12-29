#!/usr/bin/env node
/**
 * test-workers-chats.mjs — whole chats on a worker PC (src/workers-chats.js,
 * phase 4 of specs/workers-protocol.md), with claude-ui's real chat machinery
 * driving a fake worker over a real websocket.
 *
 * Covers: welcome offers chats; a PC without claude, an older worker, chats
 * switched off, an offline PC and a collaborator are refused (the first with
 * the install text); the places offered; chat.spawn carries claude's args,
 * the git source (https remote, the server's commit) and the chat's id but no
 * API key, and no .mcp.json lands in the server's checkout; stdin waits for
 * chat.started; stream-json from the PC becomes the chat's messages; the PC
 * goes away (header: offline), stdin sent meanwhile is held and delivered
 * after chat.attach from the right byte, nothing doubled; mcp.list gives an
 * owner chat's tools; mcp.call reaches /api/mcp/call with the chat's own
 * args (alias, session id, chat token) and the internal key; at a turn end
 * the work comes back as a real git bundle + patch into a worktree on
 * pc/<pc>/<chat>, uncommitted work uncommitted, the main checkout untouched;
 * "Bring changes back"; pullChat into a given worktree and branch (phase 5);
 * a factory chat is not pulled at turn end; a copy-source chat (no git);
 * close kills on the PC; a refusal from the PC ends the chat with the reason;
 * a chat the server does not know is stopped on hello; workersApi.
 *
 * Run: node scripts/test-workers-chats.mjs
 */
import { createServer } from 'node:http';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import WebSocket from 'ws';

let failed = 0;
const ok = (c, l, extra = '') => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (c ? '' : '  ' + String(extra).slice(0, 500))); if (!c) failed++; };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 30000) { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(10); } return null; }

const dir = mkdtempSync(join(tmpdir(), 'workers-chats-'));
const projects = join(dir, 'projects');
mkdirSync(projects, { recursive: true });
process.env.DATA_DIR = join(dir, 'data');
process.env.PROJECTS_DIR = projects;
const { createWorkersService } = await import('../src/workers.js');
const { createClaudeUiSessions } = await import('../src/claude-ui.js');
const { chatToken } = await import('../src/chat-token.js');
const { unsafeTar } = await import('../src/workers-chats.js');

// ── A PC's files are checked before they are unpacked on the server ──
{
  const t = join(dir, 'tars'); mkdirSync(join(t, 'in', 'sub'), { recursive: true });
  writeFileSync(join(t, 'in', 'ok.txt'), 'ok');
  writeFileSync(join(t, 'in', 'sub', 'b.txt'), 'b');
  const sh = (...a) => execFileSync('tar', a, { cwd: t });
  sh('-cf', 'good.tar', '-C', 'in', 'ok.txt', 'sub');
  // Symlinks need ln, which a Windows runner lacks: those two cases run elsewhere.
  const links = process.platform !== 'win32';
  if (links) {
    execFileSync('ln', ['-s', '../../etc/passwd', join(t, 'in', 'evil')]);
    sh('-cf', 'link.tar', '-C', 'in', 'ok.txt', 'evil');
    execFileSync('ln', ['-s', 'sub/b.txt', join(t, 'in', 'inside')]);
    sh('-cf', 'inlink.tar', '-C', 'in', 'inside', 'sub');
  }
  // GNU tar strips "../" when it writes; ours keeps the name as given.
  { const { writeTar } = await import('../src/tar-lite.js'); const parts = []; await writeTar(join(t, 'in', 'sub'), ['../ok.txt'], (b) => { parts.push(Buffer.from(b)); }); writeFileSync(join(t, 'dots.tar'), Buffer.concat(parts)); }
  ok(await unsafeTar(join(t, 'good.tar')) === '', 'a PC\'s tar with plain files: unpacked');
  if (links) {
    ok(/link that points outside/.test(await unsafeTar(join(t, 'link.tar'))), 'a symlink pointing outside the folder: refused');
    ok(await unsafeTar(join(t, 'inlink.tar')) === '', 'a symlink inside the folder: fine');
  }
  const d = await unsafeTar(join(t, 'dots.tar'));
  ok(/leaves the folder/.test(d), 'a "../" path: refused', d);
}
const { CLAUDE_MISSING, pullBranch } = await import('../src/workers-chats.js');

// A project: a git repo whose origin is GitHub (never contacted: the PC is fake).
const proj = join(projects, 'proj');
mkdirSync(proj, { recursive: true });
const gitIn = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const g = (...a) => gitIn(proj, ...a);
g('init', '-q', '-b', 'main');
g('config', 'core.autocrlf', 'false');
writeFileSync(join(proj, 'a.txt'), 'one\n');
writeFileSync(join(proj, 'b.txt'), 'two\n');
g('add', '.'); g('commit', '-qm', 'first');
const headSha = g('rev-parse', 'HEAD');
g('remote', 'add', 'origin', 'git@github.com:someone/proj.git');
// A project without git (copy source).
const plain = join(projects, 'plain');
mkdirSync(plain, { recursive: true });
writeFileSync(join(plain, 'notes.txt'), 'plain\n');

// The server: the worker link, plus a stub /api/mcp/call that says what it got.
const INTERNAL = 'k-internal-test';
const mcpCalls = [];
let pathToolStub = null;   // set by the test of files a PC chat names
let svc;
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname;
  if (path === '/api/mcp/call' && req.method === 'POST') {
    const parts = []; for await (const c of req) parts.push(c);
    const body = JSON.parse(Buffer.concat(parts).toString('utf8'));
    mcpCalls.push({ key: req.headers['x-api-key'], ...body });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    let answer = req.headers['x-api-key'] === INTERNAL ? { ok: true, tool: body.tool, echo: body.args } : { error: 'Invalid API key' };
    // The tools that read a file by path: what the real handlers do with it.
    if (req.headers['x-api-key'] === INTERNAL && pathToolStub) { const r = await pathToolStub(body.tool, body.args || {}); if (r) answer = r; }
    res.end(JSON.stringify(answer));
    return;
  }
  if (!(await svc.handlePublic(req, res, path))) { res.writeHead(404); res.end(); }
});
server.on('upgrade', (req, socket, head) => { if (!svc.handleUpgrade(req, socket, head)) socket.destroy(); });
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
// A copy says how far it is at every piece here (once a second in real use), and keeps the link warm at every file compared.
// (pcLinkKeepMs: the copy behind send_file_to_user's half-hour link, kept for half a second here.
// pcFileProgress*: the chat says a file from a PC is on its way from 5 KB up, at every piece; 20 MB and once a second in real use.
// pcLimitOverrides: a limit lowered for one check, so "just under the limit" needs no big files.)
const pcLimitOverrides = {};
// (pcGiveOverrides: the most that is sent TO a PC in one file, lowered for one check.)
const pcGiveOverrides = {};
const svcLog = [];
svc = createWorkersService({ dataDir: join(dir, 'data'), serverVersion: 't', log: (line) => { svcLog.push(String(line)); }, mcpApi: () => ({ url: base, key: INTERNAL }), jobsOptions: { copyProgressMs: 0, copyKeepaliveMs: 0 },
  chatsOptions: { pcLinkKeepMs: 500, pcFileProgressMin: 5000, pcFileProgressMs: 0, pcLimitOverrides, pcGiveOverrides } });
const ui = createClaudeUiSessions({ apiUrl: base, apiKey: INTERNAL });
ui.setRemote({ launch: (w, o) => svc.chats.launch(w, o), status: (w, id) => svc.chats.status(w, id) });
ui.onTurnEnd((id) => svc.chats.onTurnEnd(id));

function fakeWorker(key, { caps = ['info', 'terminal', 'pause', 'jobs', 'chats'], chats = [], tools = { git: '2.4', claude: '2.1.300' } } = {}) {
  const got = [];
  const ws = new WebSocket(base.replace('http', 'ws') + '/api/workers/link', { headers: { Authorization: 'Bearer ' + key } });
  const w = { ws, got, closed: false };
  ws.on('message', (raw) => got.push(JSON.parse(raw.toString())));
  ws.on('close', () => { w.closed = true; });
  w.send = (m) => ws.send(JSON.stringify(m));
  w.of = (type, chat) => got.filter(m => m.type === type && (!chat || m.chat === chat));
  w.ready = new Promise((resolve) => ws.on('open', () => {
    w.send({ type: 'hello', proto: 1, version: '0.4.0', kind: 'headless', name: 'x', caps, chats, info: { os: 'linux', arch: 'x86_64', tools, allow: { chats: true, commands: true } } });
    resolve();
  }));
  return w;
}
const joinPc = (name, deviceId) => svc.act({ action: 'join-self', name, deviceId, kind: 'native', version: '1.30', os: 'linux' });
const out = (w, chat, off, obj) => { const b = Buffer.from(JSON.stringify(obj) + '\n'); w.send({ type: 'chat.out', chat, stream: 'stdout', off, b64: b.toString('base64') }); return off + b.length; };
const stdinOf = (w, chat) => w.of('chat.in', chat).map(m => Buffer.from(m.b64, 'base64').toString('utf8')).join('');

const presence = [];
svc.workersApi.onChange((id, online) => presence.push([id, online]));

const k1 = joinPc('Big PC', 'dev-big');
const k2 = joinPc('No Claude', 'dev-nc');
const k3 = joinPc('Old PC', 'dev-old');
let big = fakeWorker(k1.key);
const nc = fakeWorker(k2.key, { tools: { git: '2.4' } });
const old = fakeWorker(k3.key, { caps: ['info', 'terminal', 'pause', 'jobs'] });
await big.ready; await nc.ready; await old.ready;
await until(() => big.of('welcome')[0] && nc.of('welcome')[0] && old.of('welcome')[0]);
ok(big.of('welcome')[0].caps.includes('chats'), 'welcome: the server offers chats');

// ── Refusals and the places offered ──
{
  const r1 = await ui.create('proj', { where: `worker:${k2.id}` });
  ok(!r1.ok && r1.error === CLAUDE_MISSING('No Claude') && /curl -fsSL https:\/\/claude\.ai\/install\.sh \| bash/.test(r1.error), 'a PC without claude: refused with how to install it', r1.error);
  const r2 = await ui.create('proj', { where: `worker:${k3.id}` });
  ok(!r2.ok && /older worker/.test(r2.error), 'an older worker (no chats cap) is never used', r2.error);
  svc.act({ action: 'set', id: k1.id, allowChats: false });
  const r3 = await ui.create('proj', { where: `worker:${k1.id}` });
  ok(!r3.ok && /does not allow chats/.test(r3.error), 'chats switched off for that PC: refused', r3.error);
  const pl = svc.act({ action: 'chat-places' });
  ok(pl.ok && pl.places.length === 0, 'and nothing is offered then', JSON.stringify(pl));
  svc.act({ action: 'set', id: k1.id, allowChats: true });
  const pl2 = svc.act({ action: 'chat-places' });
  ok(pl2.places.length === 1 && pl2.places[0].name === 'Big PC' && pl2.places[0].where === `worker:${k1.id}`, 'places: only the PC that is online, allows chats and has claude', JSON.stringify(pl2));
  const r4 = await ui.create('proj', { where: 'worker:wffffffffff' });
  ok(!r4.ok && /not joined/.test(r4.error), 'an unknown PC: refused', r4.error);
  const r5 = await ui.create('proj', { where: `worker:${k1.id}`, collaborator: { id: 'c1', name: 'Sam', key: 'x' } });
  ok(!r5.ok && /owner/.test(r5.error), 'a collaborator cannot run a chat on a PC', r5.error);
  const v = svc.list().workers.find(w => w.id === k1.id);
  ok(v.canRunChats === true && v.hasClaude === true && svc.list().workers.find(w => w.id === k3.id).canRunChats === false, 'the Workers view says which PCs can run chats');
}

// ── A chat on the PC, end to end ──
const created = await ui.create('proj', { where: `worker:${k1.id}`, title: 'On the PC' });
ok(created.ok, 'a chat on the PC is created', JSON.stringify(created));
const C = created.id;
const spawn = await until(() => big.of('chat.spawn', C)[0]);
ok(spawn && spawn.project === 'proj' && spawn.source === 'git' && spawn.git.url === 'https://github.com/someone/proj.git' && spawn.git.commit === headSha && spawn.git.branch === 'main', 'chat.spawn: the git source (https remote, the server\'s commit and branch)', JSON.stringify(spawn && spawn.git));
ok(spawn && spawn.args.includes('--input-format') && spawn.args.includes('stream-json') && spawn.args.includes('--permission-prompt-tool') && !spawn.args.includes('--mcp-config') && !spawn.args.includes('--add-dir'), 'chat.spawn: claude\'s stream-json args, no server-side --mcp-config', JSON.stringify(spawn && spawn.args));
ok(spawn && spawn.env.CRUNDI_CHAT_ID === C && !spawn.env.CRUNDI_API_KEY && !spawn.env.CRUNDI_CHAT_TOKEN && !spawn.env.CRUNDI_API_URL, 'chat.spawn env: the chat\'s id, never the API key or the chat token', JSON.stringify(spawn && spawn.env));
ok(!existsSync(join(proj, '.mcp.json')), 'no .mcp.json is written into the server\'s checkout for it');
await sleep(100);
ok(big.of('chat.in', C).length === 0, 'stdin waits until the PC says the chat started');
big.send({ type: 'chat.started', chat: C, pid: 4242 });
const init = await until(() => { const t = stdinOf(big, C); return t.includes('"subtype":"initialize"') ? t : null; });
ok(!!init, 'then the initialize request reaches the PC\'s claude', stdinOf(big, C));
const initReq = JSON.parse(init.split('\n')[0]).request_id;
let off = 0;
off = out(big, C, off, { type: 'control_response', response: { subtype: 'success', request_id: initReq, response: { commands: [], models: [] } } });
off = out(big, C, off, { type: 'system', subtype: 'init', session_id: '11111111-2222-3333-4444-555555555555', model: 'opus', tools: [] });
off = out(big, C, off, { type: 'assistant', message: { id: 'm1', role: 'assistant', content: [{ type: 'text', text: 'Hello from the PC' }] }, parent_tool_use_id: null });
const said = await until(() => (ui.history(C)?.messages || []).find(m => m.kind === 'assistant-text' && /Hello from the PC/.test(m.text)));
ok(!!said, 'the PC\'s stream-json becomes the chat\'s messages');
ok(ui.history(C).sessionId === '11111111-2222-3333-4444-555555555555', 'its session id comes from the PC\'s claude');
{
  const l = ui.list().find(x => x.id === C);
  ok(l && l.where === `worker:${k1.id}` && l.pc && l.pc.name === 'Big PC' && l.pc.online === true && l.status === 'running', 'the chat list says where it runs (PC name, online)', JSON.stringify(l && l.pc));
  ok(ui.meta(C).where === `worker:${k1.id}`, 'and so does its meta');
}
ui.sendMessage(C, 'make the thing');
ok(!!(await until(() => /make the thing/.test(stdinOf(big, C)))), 'a message goes to the PC\'s claude');

// ── The PC goes away and comes back ──
const metaEvents = [];
ui.on(C, (e) => { if (e.type === 'meta' && e.pc) metaEvents.push(e.pc); });
big.ws.close();
await until(() => ui.list().find(x => x.id === C).pc.online === false);
ok(ui.list().find(x => x.id === C).pc.online === false && ui.list().find(x => x.id === C).status === 'running', 'the PC goes away: the chat shows its PC offline, still running there');
ui.remoteChanged();
ok(metaEvents.some(p => p.online === false), 'the open chat is told (meta: pc offline)');
ok(presence.some(([id, o]) => id === k1.id && o === false), 'workersApi.onChange hears the PC go');
const inBefore = big.of('chat.in', C).length;
ui.sendMessage(C, 'while you were away');
await sleep(50);
big = fakeWorker(k1.key, { chats: [{ chat: C, running: true, outBytes: off + 40 }, { chat: 'feedfacefeedface', running: true, outBytes: 0 }] });
await big.ready;
const att = await until(() => big.of('chat.attach', C)[0]);
ok(att && att.from === off, 'back: the server asks for stdout from the byte it stopped at', JSON.stringify(att));
ok(!!(await until(() => /while you were away/.test(stdinOf(big, C)))), 'what was sent while it was away is delivered now', String(inBefore));
ok(!!(await until(() => big.of('chat.kill', 'feedfacefeedface')[0])), 'a chat the server does not know is stopped on the PC');
ok(presence.some(([id, o]) => id === k1.id && o === true), 'workersApi.onChange hears it come back');
// The PC resends from an earlier byte: nothing is doubled.
{
  const before = ui.history(C).messages.filter(m => m.kind === 'assistant-text').length;
  const line = Buffer.from(JSON.stringify({ type: 'assistant', message: { id: 'm2', role: 'assistant', content: [{ type: 'text', text: 'Second, after the gap' }] }, parent_tool_use_id: null }) + '\n');
  const prevLine = Buffer.from(JSON.stringify({ type: 'assistant', message: { id: 'm1', role: 'assistant', content: [{ type: 'text', text: 'Hello from the PC' }] }, parent_tool_use_id: null }) + '\n');
  const both = Buffer.concat([prevLine, line]);
  big.send({ type: 'chat.out', chat: C, stream: 'stdout', off: off - prevLine.length, b64: both.toString('base64') });
  off += line.length;
  await until(() => ui.history(C).messages.some(m => /Second, after the gap/.test(m.text || '')));
  const after = ui.history(C).messages.filter(m => m.kind === 'assistant-text');
  ok(after.length === before + 1 && after.filter(m => /Hello from the PC/.test(m.text)).length === 1, 'resent output from an earlier byte: nothing doubled', JSON.stringify(after.map(m => m.text)));
}
ok(ui.list().find(x => x.id === C).pc.online === true, 'and the header shows the PC online again');

// ── The chat's tools: mcp.list, mcp.call ──
{
  big.send({ type: 'mcp.list', chat: C, req: 'r1' });
  const t = await until(() => big.of('mcp.tools').find(m => m.req === 'r1'));
  const names = (t && t.tools || []).map(x => x.name);
  ok(names.includes('send_message_to_user') && names.includes('show_image') && names.includes('secret_get') && names.includes('factory_start'), 'mcp.list: an owner chat\'s tools', names.length);
  ok(!names.includes('syntax_check') && !names.includes('request_owner_command') && !names.includes('factory_handoff'), 'mcp.list: not syntax_check (files are on the PC), no collaborator or run-only tools');
  big.send({ type: 'mcp.call', chat: C, req: 'r2', tool: 'kanban_list', args: {} });
  big.send({ type: 'mcp.call', chat: C, req: 'r3', tool: 'send_message_to_user', args: { message: 'hi', sessionId: 'someone-else' } });
  big.send({ type: 'mcp.call', chat: C, req: 'r4', tool: 'homepool_status', args: { project: 'other', chatToken: 'forged' } });
  const r2 = await until(() => big.of('mcp.result').find(m => m.req === 'r2'));
  const r3 = await until(() => big.of('mcp.result').find(m => m.req === 'r3'));
  const r4 = await until(() => big.of('mcp.result').find(m => m.req === 'r4'));
  ok(r2 && r2.result.ok && r2.result.tool === 'kanban_list' && r2.result.echo.alias === 'proj', 'mcp.call reaches /api/mcp/call: the project alias filled in, the JSON answer returned', JSON.stringify(r2));
  ok(r3 && r3.result.echo.sessionId === C, 'the session id is the chat\'s own, never the model\'s', JSON.stringify(r3 && r3.result));
  ok(r4 && r4.result.echo.chatToken === chatToken(C, 'proj') && r4.result.echo.project === 'proj' && r4.result.echo.sessionId === C, 'homepool: the chat\'s own project and token', JSON.stringify(r4 && r4.result));
  ok(mcpCalls.length >= 3 && mcpCalls.every(c => c.key === INTERNAL), 'the server calls itself with the internal key (it never goes to the PC)');
  const callsBefore = mcpCalls.length;
  big.send({ type: 'mcp.call', chat: C, req: 'r2', tool: 'kanban_list', args: {} });
  ok(!!(await until(() => big.of('mcp.result').filter(m => m.req === 'r2').length === 2)) && mcpCalls.length === callsBefore, 'a resent mcp.call (same req) is answered again without running the tool twice');
  big.send({ type: 'mcp.call', chat: 'nope', req: 'r5', tool: 'kanban_list', args: {} });
  const r5 = await until(() => big.of('mcp.result').find(m => m.req === 'r5'));
  ok(r5 && r5.result.ok === false && /not running on this PC/.test(r5.result.error), 'a call for a chat that is not this PC\'s is refused');
}

// ── The PC asks for code while preparing: chat.need -> chat.bundle, no req ──
{
  big.send({ type: 'chat.need', chat: C, kind: 'bundle', have: '' });
  const last = await until(() => big.of('chat.bundle', C).find(m => m.last), 8000);
  const bf = join(dir, 'need.bundle');
  if (last) writeFileSync(bf, Buffer.concat(big.of('chat.bundle', C).sort((a, b) => a.seq - b.seq).map(m => Buffer.from(m.b64, 'base64'))));
  let heads = '';
  try { heads = execFileSync('git', ['bundle', 'list-heads', bf], { cwd: proj, encoding: 'utf8' }); } catch { /* none */ }
  ok(last && !last.req && heads.includes(headSha), 'chat.need is answered with a git bundle as chat.bundle, no req', heads);
}

// ── The PC side of a pull: a real clone, commits on pc/<chat>, uncommitted work ──
const pcDir = join(dir, 'pc-clone');
execFileSync('git', ['clone', '-q', proj, pcDir]);
gitIn(pcDir, 'config', 'core.autocrlf', 'false');
gitIn(pcDir, 'checkout', '-q', '-b', `pc/${C}`, headSha);
writeFileSync(join(pcDir, 'a.txt'), 'one\nchanged on the PC\n');
writeFileSync(join(pcDir, 'new.txt'), 'made on the PC\n');
gitIn(pcDir, 'add', '.'); gitIn(pcDir, 'commit', '-qm', 'work on the PC');
const pcHead = gitIn(pcDir, 'rev-parse', 'HEAD');
writeFileSync(join(pcDir, 'b.txt'), 'two\nnot committed yet\n');
function answerPull(w, chat, { patchText } = {}) {
  return (async () => {
    const p = await until(() => w.of('chat.pull', chat).find(m => !m.answered), 8000);
    if (!p) return null;
    p.answered = true;
    const bf = join(dir, `b-${p.req}.bundle`);
    execFileSync('git', ['bundle', 'create', '-q', bf, `refs/heads/pc/${chat}`, `^${p.base}`], { cwd: pcDir, stdio: 'pipe' });
    const bytes = readFileSync(bf);
    const half = Math.floor(bytes.length / 2);
    w.send({ type: 'chat.bundle', chat, req: p.req, seq: 0, b64: bytes.subarray(0, half).toString('base64'), last: false });
    w.send({ type: 'chat.bundle', chat, req: p.req, seq: 1, b64: bytes.subarray(half).toString('base64'), last: true, head: pcHead });
    const patch = patchText != null ? Buffer.from(patchText) : execFileSync('git', ['diff', '--binary', 'HEAD'], { cwd: pcDir });
    w.send({ type: 'chat.patch', chat, req: p.req, b64: patch.toString('base64') });
    return p;
  })();
}

// ── A turn ends: the work comes back ──
{
  const answering = answerPull(big, C);
  off = out(big, C, off, { type: 'result', subtype: 'success', total_cost_usd: 0.01, duration_ms: 5, num_turns: 1 });
  const p = await answering;
  ok(p && p.base === headSha, 'a turn end sends chat.pull with the commit the chat started from', JSON.stringify(p));
  const wt = join(dir, 'data', 'workers', 'worktrees', 'proj', C);
  const br = pullBranch('Big PC', C);
  ok(br === `pc/big-pc/${C.slice(0, 8)}`, 'the branch is pc/<pc>/<chat>', br);
  const landed = await until(() => svc.chats.view(C)?.lastPull?.ok, 15000);
  ok(!!landed, 'the pull lands', JSON.stringify(svc.chats.view(C)));
  ok(existsSync(wt) && gitIn(wt, 'rev-parse', '--abbrev-ref', 'HEAD') === br && gitIn(wt, 'rev-parse', 'HEAD') === pcHead, 'the worktree is on that branch at the PC\'s head', existsSync(wt) ? gitIn(wt, 'log', '--oneline', '-3') : 'no worktree');
  ok(existsSync(wt) && readFileSync(join(wt, 'new.txt'), 'utf8') === 'made on the PC\n' && readFileSync(join(wt, 'b.txt'), 'utf8') === 'two\nnot committed yet\n' && gitIn(wt, 'status', '--porcelain') === 'M b.txt', 'committed work is committed, uncommitted work stays uncommitted', existsSync(wt) ? gitIn(wt, 'status', '--porcelain') : '');
  ok(g('rev-parse', 'HEAD') === headSha && g('status', '--porcelain') === '' && g('rev-parse', '--abbrev-ref', 'HEAD') === 'main', 'nothing is written into the server\'s main checkout', g('status', '--porcelain'));
  const l = ui.list().find(x => x.id === C);
  ok(l.pc.branch === br && l.pc.worktree === wt, 'the chat says where the branch is', JSON.stringify(l.pc));
}

// ── "Bring changes back" again: the uncommitted work changed meanwhile ──
{
  writeFileSync(join(pcDir, 'b.txt'), 'two\nchanged again\n');
  const answering = answerPull(big, C);
  const r = {};
  await svc.handleApi({ method: 'POST' }, null, '/api/workers', {
    principal: {}, isOwner: () => true,
    readBody: async () => JSON.stringify({ action: 'chat-pull', chat: C }),
    json: (_res, body) => { r.body = body; },
  });
  await answering;
  ok(r.body && r.body.ok && r.body.head === pcHead, 'Bring changes back (POST /api/workers chat-pull) answers with the head', JSON.stringify(r.body));
  const wt = join(dir, 'data', 'workers', 'worktrees', 'proj', C);
  ok(readFileSync(join(wt, 'b.txt'), 'utf8') === 'two\nchanged again\n' && gitIn(wt, 'status', '--porcelain') === 'M b.txt', 'the worktree follows the PC (the earlier patch replaced, not doubled)', gitIn(wt, 'status', '--porcelain'));
}

// ── pullChat (phase 5): into a run's worktree, onto its branch ──
{
  const runWt = join(dir, 'run-wt');
  g('worktree', 'add', '-q', '-b', 'factory/run-1', runWt, headSha);
  const answering = answerPull(big, C);
  const r = await svc.workersApi.chats.pullChat(C, { base: headSha, intoWorktree: runWt, branch: 'factory/run-1' });
  const p = await answering;
  ok(p && p.base === headSha, 'pullChat asks from the base it is given');
  ok(r.ok && r.head === pcHead, 'pullChat: ok with the head', JSON.stringify(r));
  ok(gitIn(runWt, 'rev-parse', 'HEAD') === pcHead && gitIn(runWt, 'rev-parse', '--abbrev-ref', 'HEAD') === 'factory/run-1' && gitIn(runWt, 'status', '--porcelain') === 'M b.txt', 'the PC\'s commits are on the run\'s branch, its uncommitted work applied uncommitted', gitIn(runWt, 'status', '--porcelain'));
  // ── The same work a second time, into the next step's workspace (A16) ──
  {
    const T = r.tree;
    ok(/^[0-9a-f]{40}$/.test(T || ''), 'pullChat says what the PC\'s folder holds, as a tree', JSON.stringify(r));
    const as = ['-c', 'user.name=t', '-c', 'user.email=t@t'];
    const wtNext = join(dir, 'run-next');
    // What the run does at a handoff: commit it; someone else then changes the same file; a new workspace is cut.
    gitIn(runWt, 'checkout', '-q', '-b', 'factory/run-next');
    gitIn(runWt, 'add', '.'); gitIn(runWt, ...as, 'commit', '-qm', 'the step');
    writeFileSync(join(runWt, 'b.txt'), 'ONE LINE MORE\n' + readFileSync(join(runWt, 'b.txt'), 'utf8'));
    gitIn(runWt, 'add', '.'); gitIn(runWt, ...as, 'commit', '-qm', 'someone else');
    const at = gitIn(runWt, 'rev-parse', 'HEAD');
    gitIn(runWt, 'checkout', '-q', 'factory/run-1');
    g('worktree', 'add', '-q', '-b', 'factory/run-next-ws', wtNext, at);
    const again = async (brought) => {
      const a = answerPull(big, C);
      const x = await svc.workersApi.pullChat(C, { base: headSha, intoWorktree: wtNext, branch: 'factory/run-next-ws', ...(brought ? { brought } : {}) });
      await a; return x;
    };
    const same = await again(T);
    ok(same.ok && same.nothing && same.tree === T && gitIn(wtNext, 'status', '--porcelain') === '' && gitIn(wtNext, 'rev-parse', 'HEAD') === at, 'the same uncommitted work again: nothing to bring, nothing changed', JSON.stringify(same) + gitIn(wtNext, 'status', '--porcelain'));
    // More work on the PC since, on top of what came back: only that comes.
    writeFileSync(join(pcDir, 'since.txt'), 'new since the handoff\n');
    execFileSync('git', ['add', '-N', 'since.txt'], { cwd: pcDir });
    const more = await again(T);
    ok(more.ok && !more.nothing && more.tree !== T && gitIn(wtNext, 'status', '--porcelain').split('\n').length === 1 && readFileSync(join(wtNext, 'since.txt'), 'utf8') === 'new since the handoff\n', 'work done since: only that is applied', JSON.stringify(more) + gitIn(wtNext, 'status', '--porcelain'));
    gitIn(wtNext, 'reset', '-q', '--hard'); gitIn(wtNext, 'clean', '-fdq');
    // A real clash: refused, and the workspace left clean.
    const b0 = readFileSync(join(pcDir, 'b.txt'), 'utf8');
    writeFileSync(join(pcDir, 'b.txt'), 'two\nthe PC says this\n');
    writeFileSync(join(wtNext, 'b.txt'), 'ONE LINE MORE\ntwo\nthe server says that\n');
    gitIn(wtNext, ...as, 'commit', '-qam', 'clash');
    const clash = await again(T);
    ok(!clash.ok && /did not apply/.test(clash.error) && gitIn(wtNext, 'status', '--porcelain') === '', 'a clash is refused, and leaves no half-applied files behind', JSON.stringify(clash) + gitIn(wtNext, 'status', '--porcelain'));
    writeFileSync(join(pcDir, 'b.txt'), b0);
    execFileSync('git', ['reset', '-q', '--', 'since.txt'], { cwd: pcDir }); rmSync(join(pcDir, 'since.txt'));
    g('worktree', 'remove', '--force', wtNext);
  }
  const bad = await svc.workersApi.chats.pullChat('0000000000000000', {});
  ok(!bad.ok && bad.error, 'pullChat for a chat not on a PC: an error, not a throw');
  ok(svc.workersApi.resolve('big pc')?.id === k1.id && svc.workersApi.resolve(k1.id)?.name === 'Big PC' && svc.workersApi.resolve('nobody') === null && svc.workersApi.isOnline(k1.id) === true, 'workersApi.resolve and isOnline');
  // The factory runner calls workersApi.pullChat (top level); chats.pullChat is the same, kept.
  ok(['pullChat', 'syncChat', 'resolve', 'isOnline', 'onChange'].every(k => typeof svc.workersApi[k] === 'function') && svc.workersApi.pullChat === svc.workersApi.chats.pullChat, 'workersApi has pullChat and syncChat (as the runner calls them), chats.pullChat, resolve, isOnline, onChange');
  const bad2 = await svc.workersApi.pullChat('0000000000000000', {});
  ok(!bad2.ok && bad2.error, 'workersApi.pullChat at the top level: an error for a chat not on a PC, not a throw');

  // ── syncChat: the live chat's folder on the PC brought up to a new commit, in place ──
  const older = await svc.workersApi.syncChat(C, { cwd: runWt });
  ok(!older.ok && older.unsupported && /older worker/.test(older.error), 'syncChat with a worker without chat-sync: unsupported (the runner then starts a fresh chat)', JSON.stringify(older));
  const ob = svc.chats.view(C)?.outBytes || 0;
  big.ws.close();
  await until(() => big.closed);
  big = fakeWorker(k1.key, { caps: ['info', 'terminal', 'pause', 'jobs', 'chats', 'chat-sync'], chats: [{ chat: C, running: true, outBytes: ob }] });
  await big.ready;
  await until(() => big.of('welcome')[0]);
  writeFileSync(join(runWt, 'later.txt'), 'committed on the server after the chat started\n');
  gitIn(runWt, 'add', '.'); gitIn(runWt, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'later on the server');
  const runHead = gitIn(runWt, 'rev-parse', 'HEAD');
  const syncing = svc.workersApi.syncChat(C, { cwd: runWt });
  const sm = await until(() => big.of('chat.sync', C)[0], 10000);
  ok(sm && sm.req && sm.git && sm.git.commit === runHead && sm.git.branch === 'factory/run-1' && /^https:/.test(sm.git.url), 'chat.sync carries the run\'s head, its branch and the https remote', JSON.stringify(sm));
  // The PC lacks the commit (GitHub has not got it): it asks for a bundle, as at spawn.
  big.send({ type: 'chat.need', chat: C, kind: 'bundle', have: '' });
  const bl = await until(() => big.of('chat.bundle', C).find(m => m.last && !m.req), 15000);
  ok(!!bl, 'while it syncs, the PC\'s chat.need is answered with a bundle (no req)');
  big.send({ type: 'chat.synced', chat: C, req: sm.req, ok: true, head: runHead, ffwd: true, stashed: false });
  const sr = await syncing;
  ok(sr.ok && sr.head === runHead && sr.ffwd === true, 'chat.synced answers syncChat', JSON.stringify(sr));
  ok(svc.chats.view(C)?.base === runHead, 'the chat\'s base is now the run\'s head (its next pull is from there)', JSON.stringify(svc.chats.view(C)?.base));
  const failing = svc.workersApi.syncChat(C, { cwd: runWt });
  const sm2 = await until(() => big.of('chat.sync', C)[1], 10000);
  big.send({ type: 'chat.synced', chat: C, req: sm2.req, ok: false, error: 'fetch failed' });
  const fr = await failing;
  ok(!fr.ok && !fr.unsupported && fr.error === 'fetch failed', 'a failed sync says why (the runner then starts a fresh chat)', JSON.stringify(fr));
}

// ── A pull that fails on the PC ──
{
  const pulling = svc.chats.pull(C);
  const p = await until(() => big.of('chat.pull', C).find(m => !m.answered));
  p.answered = true;
  big.send({ type: 'chat.patch', chat: C, req: p.req, b64: '', error: 'git diff failed' });
  const r = await pulling;
  ok(!r.ok && /git diff failed/.test(r.error), 'an error on chat.patch fails the pull with it', JSON.stringify(r));
}

// ── Interrupt and close reach the PC ──
{
  ui.interrupt(C);
  ok(!!(await until(() => /"subtype":"interrupt"/.test(stdinOf(big, C)))), 'interrupt goes to the PC\'s claude (a control request)');
  ui.close(C);
  const k = await until(() => big.of('chat.kill', C)[0]);
  ok(k && k.signal === 'SIGTERM', 'closing the chat kills it on the PC', JSON.stringify(k));
  ok(big.of('chat.in', C).some(m => m.eof === true), 'and its stdin is closed there (chat.in eof)');
  big.send({ type: 'chat.exit', chat: C, code: 0 });
}

// ── A factory chat is not pulled at its turn end; it gets the run's tools ──
{
  const f = await ui.create('proj', { where: `worker:${k1.id}`, factory: { runId: 'run1', role: 'employee', employeeId: 'e1' }, extraEnv: { CRUNDI_FACTORY_RUN: 'run1' }, sessionMode: 'new' });
  ok(f.ok, 'a factory chat on the PC', JSON.stringify(f));
  big.send({ type: 'chat.started', chat: f.id, pid: 1 });
  const sp = await until(() => big.of('chat.spawn', f.id)[0]);
  ok(sp && sp.env.CRUNDI_FACTORY_RUN === 'run1', 'its env carries the run');
  big.send({ type: 'mcp.list', chat: f.id, req: 'f1' });
  const t = await until(() => big.of('mcp.tools').find(m => m.req === 'f1'));
  const names = t.tools.map(x => x.name);
  ok(names.includes('factory_handoff') && !names.includes('factory_start'), 'a run\'s chat is offered the run tools, not the building ones');
  out(big, f.id, 0, { type: 'result', subtype: 'success', num_turns: 1 });
  await sleep(300);
  ok(big.of('chat.pull', f.id).length === 0, 'its turn end does not pull (the run does, with pullChat)');
  ui.close(f.id);
}

// ── The PC refuses ──
{
  const r = await ui.create('proj', { where: `worker:${k1.id}`, sessionMode: 'new' });
  const exitP = new Promise((res) => ui.on(r.id, (e) => { if (e.type === 'exit') res(e); }));
  await until(() => big.of('chat.spawn', r.id)[0]);
  big.send({ type: 'chat.refused', chat: r.id, error: 'Chats are off on this PC.' });
  const e = await Promise.race([exitP, sleep(3000).then(() => null)]);
  ok(!!e && ui.list().find(x => x.id === r.id).status === 'exited', 'a refusal from the PC ends the chat');
  ok(ui.history(r.id).messages.some(m => m.kind === 'error' && /Chats are off on this PC/.test(m.text)), 'and says why in the chat');
  // What a factory run reads to tell the Manager why (workersApi.chatEnd).
  const end = svc.workersApi.chatEnd(r.id);
  ok(end && end.reason === 'Chats are off on this PC.' && end.started === false, 'the reason is kept for whoever asks why the chat ended, with whether claude ever ran', JSON.stringify(end));
  ok(svc.workersApi.chatEnd('no-such-chat') === null, 'an unknown chat has no end reason');
  ui.close(r.id);
}

// ── The PC could not prepare the folder: its words reach the chat ──
{
  const why = 'preparing the folder failed: the server\'s bundle did not give commit d6281ed25add: git said: Repository lacks these prerequisite commits: 317833ab6b7f';
  const r = await ui.create('proj', { where: `worker:${k1.id}`, sessionMode: 'new' });
  const exitP = new Promise((res) => ui.on(r.id, (e) => { if (e.type === 'exit') res(e); }));
  await until(() => big.of('chat.spawn', r.id)[0]);
  ok(svc.workersApi.chatEnd(r.id) === null, 'a chat that is starting has no end reason');
  big.send({ type: 'chat.refused', chat: r.id, error: `${why}\n$ git fetch -q x.bundle` });
  await Promise.race([exitP, sleep(3000).then(() => null)]);
  ok(ui.history(r.id).messages.some(m => m.kind === 'error' && m.text.includes(why)), 'a folder that could not be prepared: the chat shows what git said');
  const end = svc.workersApi.chatEnd(r.id);
  ok(end && end.reason.startsWith(why) && end.started === false, 'and the same reason is there for the factory', JSON.stringify(end));
  ui.close(r.id);
}

// ── The PC no longer knows a chat ──
{
  const r = await ui.create('proj', { where: `worker:${k1.id}`, sessionMode: 'new' });
  await until(() => big.of('chat.spawn', r.id)[0]);
  big.send({ type: 'chat.started', chat: r.id, pid: 3 });
  big.send({ type: 'chat.exit', chat: r.id, code: -1, unknown: true });
  await until(() => ui.list().find(x => x.id === r.id)?.status === 'exited');
  ok(ui.history(r.id).messages.some(m => m.kind === 'error' && /no longer had this chat/.test(m.text)), 'chat.exit unknown: the chat ends saying the PC no longer had it');
  ui.close(r.id);
}

// ── A copy-source chat (a project without git) ──
{
  const r = await ui.create('plain', { where: `worker:${k1.id}`, sessionMode: 'new' });
  ok(r.ok, 'a chat on a project without git', JSON.stringify(r));
  const sp = await until(() => big.of('chat.spawn', r.id)[0]);
  ok(sp && sp.source === 'copy' && !sp.git, 'chat.spawn: the copy source');
  big.send({ type: 'chat.manifest', chat: r.id, files: {} });
  const last = await until(() => big.of('chat.files', r.id).find(m => m.last), 8000);
  ok(last && !last.req && Array.isArray(last.removed), 'chat.manifest is answered with chat.files, no req (the copy as for a job)');
  const tarFile = join(dir, 'src.tar');
  writeFileSync(tarFile, Buffer.concat(big.of('chat.files', r.id).sort((a, b) => a.seq - b.seq).map(m => Buffer.from(m.b64, 'base64'))));
  ok(last && execFileSync('tar', ['-tf', tarFile], { encoding: 'utf8' }).split(/\r?\n/).filter(Boolean).join() === 'notes.txt', 'the PC asks for the files and gets them as a tar');
  big.send({ type: 'chat.started', chat: r.id, pid: 2 });
  // Bring it back: the changed files as a tar.
  const pcCopy = join(dir, 'pc-copy'); mkdirSync(pcCopy);
  writeFileSync(join(pcCopy, 'notes.txt'), 'plain, edited on the PC\n');
  const tf = join(dir, 'back.tar');
  execFileSync('tar', ['-cf', tf, '-C', pcCopy, 'notes.txt']);
  const pulling = svc.chats.pull(r.id);
  const p = await until(() => big.of('chat.pull', r.id)[0]);
  big.send({ type: 'chat.files', chat: r.id, req: p.req, seq: 0, b64: readFileSync(tf).toString('base64'), last: true, removed: ['old.txt'] });
  const res = await pulling;
  const back = join(plain, '.crundi', 'pc-changes', r.id);
  ok(res.ok && readFileSync(join(back, 'notes.txt'), 'utf8') === 'plain, edited on the PC\n' && readFileSync(join(back, 'removed.txt'), 'utf8') === 'old.txt\n', 'copy source without git: the files land in .crundi/pc-changes/<chat>/ with removed.txt', JSON.stringify(res));
  ok(readFileSync(join(plain, 'notes.txt'), 'utf8') === 'plain\n', 'the project\'s own file is untouched');
  ui.close(r.id);
}

// ── A copy that leaves files out, says how far it is, or cannot be made at all ──
//
// A chat for a project without git gets a copy of it on the PC. One file the
// server could not read made that copy fail after ten minutes of sending, and
// nobody told the PC: it waited out its own ten minutes and the chat ended
// with "no chat.files from the server for 10 minutes".
{
  const { chmodSync } = await import('node:fs');
  // chmod 000 keeps nobody out on Windows, nor root anywhere.
  const canDeny = process.platform !== 'win32' && !(process.getuid && process.getuid() === 0);
  if (!canDeny) console.log('SKIP  the unreadable-file case needs a system where chmod 000 keeps this user out');
  const k4 = joinPc('New PC', 'dev-new');
  // A worker that understands a last piece with `error`; "Big PC" above is one that does not.
  const newer = fakeWorker(k4.key, { caps: ['info', 'terminal', 'pause', 'jobs', 'chats', 'source-errors'] });
  await newer.ready; await until(() => newer.of('welcome')[0]);
  const locked = [];
  const exitOf = (id) => new Promise((res) => ui.on(id, (e) => { if (e.type === 'exit') res(e); }));
  const errorsIn = (id) => (ui.history(id)?.messages || []).filter(m => m.kind === 'error').map(m => m.text);
  try {
    // 1. A file the server cannot read: left out, named in the chat; the chat starts.
    const p2 = join(projects, 'plain2');
    mkdirSync(join(p2, 'data'), { recursive: true });
    writeFileSync(join(p2, 'notes.txt'), 'plain\n');
    writeFileSync(join(p2, 'data', 'big.bin'), Buffer.alloc(2 * 1024 * 1024, 3));
    writeFileSync(join(p2, 'data', 'RustDesk.toml'), 'key = 1\n');
    if (canDeny) { chmodSync(join(p2, 'data', 'RustDesk.toml'), 0o000); locked.push(join(p2, 'data', 'RustDesk.toml')); }
    const r = await ui.create('plain2', { where: `worker:${k4.id}`, sessionMode: 'new' });
    ok(r.ok, 'a copy chat on a newer worker is created', JSON.stringify(r));
    // Every notice the chat shows, and every change to one, in order.
    const seen = [];
    ui.on(r.id, (e) => {
      if (e.type === 'entry' && e.entry.kind === 'notice') seen.push({ id: e.entry.id, kind: 'notice', text: e.entry.text });
      if (e.type === 'patch') seen.push({ id: e.id, ...e.patch });
    });
    await until(() => newer.of('chat.spawn', r.id)[0]);
    newer.send({ type: 'chat.manifest', chat: r.id, files: {} });
    const last = await until(() => newer.of('chat.files', r.id).find(m => m.last), 8000);
    ok(last && !last.error && !last.req, 'a copy with a file the server cannot read still reaches its last piece', JSON.stringify(last).slice(0, 300));
    await sleep(80);
    const tarFile = join(dir, 'plain2.tar');
    writeFileSync(tarFile, Buffer.concat(newer.of('chat.files', r.id).sort((a, b) => a.seq - b.seq).map(m => Buffer.from(m.b64, 'base64'))));
    const names = execFileSync('tar', ['-tf', tarFile], { encoding: 'utf8' }).split(/\r?\n/).filter(Boolean).sort();
    ok(names.join() === (canDeny ? 'data/big.bin,notes.txt' : 'data/RustDesk.toml,data/big.bin,notes.txt'), 'the tar holds the rest', names.join());
    const first = seen.find(x => /^Copying the project to New PC: /.test(x.text || ''));
    ok(!!first && seen.some(x => /^Copying the project to New PC: \d of \d files, [\d.]+ of 2\.0 MB$/.test(x.text || '')), 'while the copy goes, the chat says how far it is: files and MB', seen.map(x => x.text).filter(Boolean).slice(0, 4).join(' | '));
    ok(!!first && seen.filter(x => x.kind === 'notice' && /^Copying the project/.test(x.text || '')).length === 1 && seen.some(x => x.id === first.id && x.text && x.text !== first.text && !x.kind),
      'as ONE line that is rewritten, not a line per update');
    ok(!!first && seen.some(x => x.id === first.id && x.kind === 'gone') && !(ui.history(r.id).messages || []).some(m => /^Copying the project/.test(m.text || '')), 'and the line is taken away when the copy is over');
    if (canDeny) {
      ok(last.skippedCount === 1 && last.skipped[0].path === 'data/RustDesk.toml' && last.skipped[0].reason === 'permission denied', 'the last piece names the file that was left out, and why', JSON.stringify(last.skipped));
      ok((ui.history(r.id).messages || []).some(m => m.kind === 'notice' && m.text === 'Not copied to New PC: data/RustDesk.toml (permission denied).'), 'the chat says which file was not copied, and why',
        (ui.history(r.id).messages || []).map(m => `${m.kind}:${m.text}`).join(' | '));
    }
    newer.send({ type: 'chat.started', chat: r.id, pid: 77 });
    ok(!!(await until(() => svc.chats.view(r.id)?.state === 'running')) && errorsIn(r.id).length === 0, 'and the chat starts', JSON.stringify(svc.chats.view(r.id)));
    ui.close(r.id);

    // 2. A copy that cannot be made at all (the project's folder is gone): the
    // chat ends at once with the reason, whichever worker it is.
    let n = 0;
    for (const [w, k, name, newWorker] of [[newer, k4, 'New PC', true], [big, k1, 'Big PC', false]]) {
      const alias = `gone${++n}`;
      const pg = join(projects, alias);
      mkdirSync(pg, { recursive: true });
      writeFileSync(join(pg, 'x.txt'), 'x\n');
      const c = await ui.create(alias, { where: `worker:${k.id}`, sessionMode: 'new' });
      const exitP = exitOf(c.id);
      await until(() => w.of('chat.spawn', c.id)[0]);
      rmSync(pg, { recursive: true, force: true });
      const t0 = Date.now();
      w.send({ type: 'chat.manifest', chat: c.id, files: {} });
      // (Waited for as long as the bound below allows: "at once" against the PC's ten-minute wait.)
      const e = await Promise.race([exitP, sleep(60000).then(() => null)]);
      const took = Date.now() - t0;
      const why = new RegExp(`Could not copy the project to ${name}: the project folder .* cannot be read \\(no longer there\\)`);
      ok(!!e && took < 60000 && errorsIn(c.id).some(t => why.test(t)), `a copy that cannot be made (${newWorker ? 'newer' : 'older'} worker): the chat ends at once and shows the reason`, `${took} ms ${errorsIn(c.id).join(' | ')}`);
      ok(!(ui.history(c.id)?.messages || []).some(m => m.kind === 'notice' && /Starting Claude/.test(m.text || '')), 'and no "Starting Claude…" is left standing above the error');
      const end = svc.workersApi.chatEnd(c.id);
      ok(end && why.test(end.reason) && end.started === false, 'the same reason is there for a factory run to pass on', JSON.stringify(end));
      await sleep(80);
      const pieces = w.of('chat.files', c.id);
      if (newWorker) ok(pieces.length === 1 && pieces[0].last === true && why.test(pieces[0].error || ''), 'a newer worker is told why, in a last piece with the error', JSON.stringify(pieces));
      else ok(pieces.length === 0 && w.of('chat.kill', c.id).length === 1, 'an older worker gets no last piece (it would unpack a broken stream as a whole copy): it is told to stop', JSON.stringify(pieces));
      // What the PC then says about its side does not replace the reason.
      w.send({ type: 'chat.refused', chat: c.id, error: 'preparing the folder failed: closed while preparing' });
      await sleep(60);
      ok(why.test(svc.workersApi.chatEnd(c.id)?.reason || ''), 'and the PC\'s own "closed while preparing" afterwards does not replace it');
      ui.close(c.id);
    }

    // 3. A bundle the server cannot make for a chat: the same. It was only
    // logged, and the PC waited ten minutes for a chat.bundle that never came.
    for (const [w, k, name, newWorker] of [[newer, k4, 'New PC', true], [big, k1, 'Big PC', false]]) {
      const alias = `norepo${++n}`;
      const pg = join(projects, alias);
      mkdirSync(pg, { recursive: true });
      gitIn(pg, 'init', '-q', '-b', 'main');
      writeFileSync(join(pg, 'a.txt'), 'one\n');
      gitIn(pg, 'add', '.'); gitIn(pg, 'commit', '-qm', 'first');
      gitIn(pg, 'remote', 'add', 'origin', `git@github.com:someone/${alias}.git`);
      const c = await ui.create(alias, { where: `worker:${k.id}`, sessionMode: 'new' });
      const exitP = exitOf(c.id);
      const sp = await until(() => w.of('chat.spawn', c.id)[0]);
      // The chat's commit is no longer in the server's repository.
      rmSync(join(pg, '.git'), { recursive: true, force: true });
      const t0 = Date.now();
      w.send({ type: 'chat.need', chat: c.id, kind: 'bundle', have: '' });
      // (Waited for as long as the bound below allows: "at once" against the PC's ten-minute wait.)
      const e = await Promise.race([exitP, sleep(60000).then(() => null)]);
      const took = Date.now() - t0;
      const why = new RegExp(`Could not make a git bundle: Commit ${sp.git.commit.slice(0, 12)} is not in the repository on the server\\.`);
      ok(sp.source === 'git' && !!e && took < 60000 && errorsIn(c.id).some(t => why.test(t)), `a bundle the server cannot make (${newWorker ? 'newer' : 'older'} worker): the chat ends at once with the reason`, `${took} ms ${errorsIn(c.id).join(' | ')}`);
      await sleep(80);
      const pieces = w.of('chat.bundle', c.id);
      if (newWorker) ok(pieces.length === 1 && pieces[0].last === true && why.test(pieces[0].error || ''), 'a newer worker is told why, in a last piece with the error', JSON.stringify(pieces));
      else ok(pieces.length === 0 && w.of('chat.kill', c.id).length === 1, 'an older worker is told to stop', JSON.stringify(pieces));
      ui.close(c.id);
    }

    // 4. The same failure for a chat that is RUNNING (its folder being brought
    // up to a new commit): the chat is not ended for it; the PC is told.
    {
      const pg = join(projects, 'norepo-running');
      mkdirSync(pg, { recursive: true });
      gitIn(pg, 'init', '-q', '-b', 'main');
      writeFileSync(join(pg, 'a.txt'), 'one\n');
      gitIn(pg, 'add', '.'); gitIn(pg, 'commit', '-qm', 'first');
      gitIn(pg, 'remote', 'add', 'origin', 'git@github.com:someone/norepo-running.git');
      const c = await ui.create('norepo-running', { where: `worker:${k4.id}`, sessionMode: 'new' });
      await until(() => newer.of('chat.spawn', c.id)[0]);
      newer.send({ type: 'chat.started', chat: c.id, pid: 78 });
      await until(() => svc.chats.view(c.id)?.state === 'running');
      rmSync(join(pg, '.git'), { recursive: true, force: true });
      newer.send({ type: 'chat.need', chat: c.id, kind: 'bundle', have: '' });
      const piece = await until(() => newer.of('chat.bundle', c.id).find(m => m.last), 5000);
      await sleep(60);
      ok(!!piece && /Could not make a git bundle/.test(piece.error || '') && svc.chats.view(c.id)?.state === 'running' && errorsIn(c.id).length === 0,
        'a running chat whose commit cannot be bundled is told why and carries on (its sync reports the failure)', JSON.stringify(piece) + JSON.stringify(svc.chats.view(c.id)));
      ui.close(c.id);
    }
  } catch (err) {
    ok(false, 'the copy and bundle failure checks ran', err.stack || err);
  } finally {
    for (const p of locked) { try { chmodSync(p, 0o644); } catch { /* gone */ } }
    try { newer.ws.close(); } catch { /* gone */ }
  }
}

// ── A tool call names a file by path: it is the PC's file, never the server's ──
//
// A chat on a PC reaches the tools through the worker, and the call ran here
// as if the chat were local: show_image('/home/me/shot.png') opened THAT PATH
// ON THE SERVER. The file was made on the PC, so the server found nothing, or
// a different file that happened to be there.
{
  const chatMedia = await import('../src/chat-media.js');
  const mediaStore = await import('../src/media-store.js');
  const { decodeImage } = await import('../src/image-input.js');
  const { PATH_TOOLS, pathArgsOf } = await import('../src/mcp-tools.js');
  const PC_LIMITS = await (await import('../src/workers-chats.js')).pcLimits();
  const { LIMITS: SKILL_LIMITS } = await import('../src/skills-store.js');
  const { MAX_MEDIA_BYTES } = await import('../src/inbox-store.js');
  const { writeTar } = await import('../src/tar-lite.js');
  const { readdirSync, statSync, utimesSync } = await import('node:fs');
  const { basename } = await import('node:path');

  // The one table, and the limits behind it.
  ok(Object.keys(PATH_TOOLS).sort().join() === 'media_add_path,send_file_to_user,send_photo_to_user,show_audio,show_file,show_image,show_video,skill_install',
    'the tools that read a file by path are listed in one place', Object.keys(PATH_TOOLS).join());
  ok(PC_LIMITS.image.bytes === chatMedia.LIMITS.image && PC_LIMITS.video.bytes === chatMedia.LIMITS.video && PC_LIMITS.audio.bytes === chatMedia.LIMITS.audio && PC_LIMITS.file.bytes === chatMedia.LIMITS.file
    && PC_LIMITS.skill.bytes === SKILL_LIMITS.upload && PC_LIMITS.skill.folderBytes === SKILL_LIMITS.unpacked && PC_LIMITS.inbox.bytes === MAX_MEDIA_BYTES
    && Object.values(PATH_TOOLS).every(t => PC_LIMITS[t.limit] && ['call', 'chat', 'link'].includes(t.keep)),
    'each has a size limit, taken from the tool\'s own module');
  {
    const a = { path: 'a.png', caption: 'x', paths: ['b.png', { path: 'c.png', caption: 'y' }, '', 5, { caption: 'no path' }] };
    const named = pathArgsOf('show_image', a);
    named.forEach((n, i) => n.set(`/srv/${i}`));
    ok(named.map(n => n.path).join() === 'a.png,b.png,c.png' && a.path === '/srv/0' && a.paths[0] === '/srv/1' && a.paths[1].path === '/srv/2' && a.paths[1].caption === 'y',
      'the paths of a call are found (path, paths, items with a path) and can be put elsewhere', JSON.stringify(a));
    ok(pathArgsOf('kanban_list', { path: 'x' }).length === 0 && pathArgsOf('skill_install', { url: 'https://github.com/a/b' }).length === 0, 'a tool that is not one of them, or a call that names no path, has none');
  }

  // What the real handlers do with the path they are given (src/webapp.js).
  const seenByTools = [];
  pathToolStub = async (tool, a) => {
    if (!Object.prototype.hasOwnProperty.call(PATH_TOOLS, tool)) return null;
    seenByTools.push({ tool, args: JSON.parse(JSON.stringify(a)) });
    if (tool.startsWith('show_')) {
      const items = [];
      if (a.path) items.push({ path: String(a.path), caption: a.caption });
      for (const p of (Array.isArray(a.paths) ? a.paths : [])) items.push(typeof p === 'string' ? { path: p } : { path: String((p && p.path) || ''), caption: p && p.caption });
      let r; try { r = chatMedia.addMedia(String(a.sessionId || ''), tool.slice(5), items); } catch (err) { r = { ok: false, error: err.message }; }
      return r.ok ? { ok: true, shown: r.items.length, items: r.items } : r;
    }
    if (tool === 'send_photo_to_user') { const img = decodeImage({ path: a.path }); return img.ok ? { ok: true, name: basename(String(a.path)), bytes: img.buffer.length, sha: sha(img.buffer) } : img; }
    if (tool === 'send_file_to_user') {
      if (!a.path || !existsSync(a.path)) return { ok: false, error: 'File not found' };
      // As inbox-send.js: the name, a copy for the inbox, and a link that reads the path later.
      return { ok: true, name: basename(a.path), sha: sha(readFileSync(a.path)), linkedPath: a.path };
    }
    // media-store.js's own words for something that is not a file: they name the path the tool was given.
    if (tool === 'media_add_path' && a.name === 'refuse-naming-the-input') return { ok: false, error: `Not a file: ${a.path}` };
    if (tool === 'media_add_path') { const r = mediaStore.addMediaFromPath({ path: a.path, name: a.name, project: 'proj' }); return r.ok ? { ok: true, item: r.item, sha: sha(readFileSync(mediaStore.mediaFilePath(r.item))) } : r; }
    if (tool === 'skill_install') {
      // Not installed for real (that writes into the user's skills): what installFromPath would be given.
      if (a.url) return { ok: true, kind: 'url' };
      if (!a.path || !existsSync(a.path)) return { ok: false, error: 'Nothing at that path' };
      const st = statSync(a.path);
      if (st.isFile()) return { ok: true, kind: 'file', name: basename(a.path), sha: sha(readFileSync(a.path)) };
      const files = [];
      const walk = (d, rel) => { for (const n of readdirSync(d).sort()) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p, rel + n + '/'); else files.push(rel + n); } };
      walk(a.path, '');
      return { ok: true, kind: 'folder', name: basename(a.path), files, skillMd: existsSync(join(a.path, 'SKILL.md')) ? readFileSync(join(a.path, 'SKILL.md'), 'utf8') : '' };
    }
    return null;
  };
  const { createHash } = await import('node:crypto');
  const sha = (b) => createHash('sha256').update(b).digest('hex');

  // A PC: its own disk (path -> bytes, or how reading it fails), answering
  // `mcp.need` the way the worker does, in small pieces.
  const k5 = joinPc('Files PC', 'dev-files');
  const PNG_PC = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  // A different picture (2x1), for the server's disk: same path, other bytes.
  const PNG_SERVER = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]), Buffer.from('IHDR'), Buffer.from([0, 0, 0, 2, 0, 0, 0, 1, 8, 6, 0, 0, 0]), Buffer.alloc(40, 7)]);
  const wavHead = Buffer.alloc(44); wavHead.write('RIFF', 0); wavHead.writeUInt32LE(36 + 800, 4); wavHead.write('WAVE', 8); wavHead.write('fmt ', 12);
  const WAV = Buffer.concat([wavHead, Buffer.alloc(800, 128)]);
  const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(600, 1)]);
  const REPORT = Buffer.from('report made on the PC\n'.repeat(400));   // several pieces
  const disk = new Map();
  const PIECE = 3000;
  const needs = [];
  let dropAfter = 0;         // close the link after this many pieces (0: never)
  function pcWorker(key, chats = []) {
    const w = fakeWorker(key, { caps: ['info', 'terminal', 'pause', 'jobs', 'chats', 'source-errors', 'mcp-files'], chats });
    w.sentPieces = 0;
    w.ws.on('message', (raw) => {
      const m = JSON.parse(raw.toString());
      if (m.type !== 'mcp.need') return;
      needs.push(m);
      const f = disk.get(m.path);
      const reply = (x) => { try { w.send({ type: 'mcp.file', req: m.req, id: m.id, ...x }); } catch { /* link gone */ } };
      if (!f) return reply({ error: 'missing', resolved: `/pc/work/${m.path}` });
      if (f.error) return reply({ error: f.error, detail: f.detail, size: f.size, name: f.name, resolved: f.resolved || m.path, folder: f.folder });
      if (f.folder && !m.folder) return reply({ error: 'folder', resolved: m.path });
      const limit = f.folder ? m.folderMax : m.max;
      const size = f.claims || f.bytes.length;
      if (size > limit && !f.lies) return reply({ error: 'too-large', size, name: f.name, resolved: m.path, folder: !!f.folder });
      for (let off = m.from; ; off += PIECE) {
        const part = f.bytes.subarray(off, off + PIECE);
        const last = off + PIECE >= f.bytes.length;
        reply({ off, b64: part.toString('base64'), last, size: f.bytes.length, name: f.name, resolved: m.path, ...(f.folder ? { folder: true } : {}) });
        w.sentPieces++;
        if (dropAfter && w.sentPieces === dropAfter) { w.ws.close(); return; }
        if (last) return;
      }
    });
    return w;
  }
  let pc = pcWorker(k5.key);
  await pc.ready; await until(() => pc.of('welcome')[0]);
  const created2 = await ui.create('proj', { where: `worker:${k5.id}`, sessionMode: 'new' });
  const F = created2.id;
  await until(() => pc.of('chat.spawn', F)[0]);
  pc.send({ type: 'chat.started', chat: F, pid: 501 });
  await until(() => svc.chats.view(F)?.state === 'running');
  let reqN = 0;
  // A tool call from the PC's claude, as the worker relays it; resolves with the tool's answer.
  const answers = [];
  const callFrom = async (w, tool, args, chat = F) => {
    const req = `f${++reqN}`;
    w.send({ type: 'mcp.call', chat, req, tool, args });
    const r = await until(() => w.of('mcp.result').find(m => m.req === req), 8000);
    if (r) answers.push(r.result);
    return { req, result: r ? r.result : null };
  };
  // Every notice the chat shows and every change to one, in order (the line for a file on its way).
  const seenF = [];
  ui.on(F, (e) => {
    if (e.type === 'entry' && e.entry.kind === 'notice') seenF.push({ id: e.entry.id, kind: 'notice', text: e.entry.text });
    if (e.type === 'patch') seenF.push({ id: e.id, ...e.patch });
  });
  const slotsOf = (chat) => { try { return readdirSync(join(dir, 'data', 'chat-media', chat, 'pc')); } catch { return []; } };
  const mediaDir = join(dir, 'data', 'chat-media', F);

  // The decoy: on the SERVER, at the very path the PC's file has, with other bytes.
  const pcHome = join(dir, 'home-on-both');
  mkdirSync(pcHome, { recursive: true });
  const shot = join(pcHome, 'shot.png');
  writeFileSync(shot, PNG_SERVER);
  disk.set(shot, { bytes: PNG_PC, name: 'shot.png' });

  try {
    // show_image: the PC's picture is what is stored and shown.
    let r = (await callFrom(pc, 'show_image', { path: shot, caption: 'the result' })).result;
    const img = r && r.items && r.items[0];
    ok(r && r.ok && r.shown === 1 && img && img.w === 1 && img.h === 1, 'show_image for a chat on a PC: shown', JSON.stringify(r));
    ok(!!img && sha(readFileSync(join(mediaDir, img.name))) === sha(PNG_PC), 'what is stored for the chat is the PC\'s picture, not the server\'s file at the same path');
    ok(sha(readFileSync(shot)) === sha(PNG_SERVER), 'the server\'s own file at that path is as it was');
    const given = seenByTools[seenByTools.length - 1].args;
    ok(given.path !== shot && given.path.startsWith(join(mediaDir, 'pc')) && basename(given.path) === 'shot.png' && given.caption === 'the result' && given.sessionId === F,
      'the tool was given the copy in the chat\'s media area, under the file\'s own name; the rest of the call is untouched', JSON.stringify(given));
    ok(needs[0].path === shot && needs[0].max === chatMedia.LIMITS.image && needs[0].from === 0 && needs[0].chat === F, 'the PC was asked for that path, with the tool\'s own limit', JSON.stringify(needs[0]));
    ok(slotsOf(F).length === 0, 'the copy is gone once the tool has taken its own', slotsOf(F).join());

    // A relative path (in the chat's folder on the PC), a video and a sound.
    disk.set('out/clip.mp4', { bytes: MP4, name: 'clip.mp4' });
    disk.set('tone.wav', { bytes: WAV, name: 'tone.wav' });
    r = (await callFrom(pc, 'show_video', { path: 'out/clip.mp4' })).result;
    ok(r && r.ok && sha(readFileSync(join(mediaDir, r.items[0].name))) === sha(MP4), 'show_video with a relative path: the PC\'s file', JSON.stringify(r));
    r = (await callFrom(pc, 'show_audio', { paths: ['tone.wav'] })).result;
    ok(r && r.ok && sha(readFileSync(join(mediaDir, r.items[0].name))) === sha(WAV), 'show_audio: the PC\'s file', JSON.stringify(r));

    // show_file: several in one call; the copy is what the download reads, under the original name.
    const reportPath = join(pcHome, 'Q3 report.txt');
    writeFileSync(reportPath, 'THE SERVER\'S OWN FILE\n');
    disk.set(reportPath, { bytes: REPORT, name: 'Q3 report.txt' });
    disk.set('notes/data.csv', { bytes: Buffer.from('a,b\n1,2\n'), name: 'data.csv' });
    r = (await callFrom(pc, 'show_file', { path: reportPath, paths: [{ path: 'notes/data.csv', caption: 'the numbers' }] })).result;
    ok(r && r.ok && r.shown === 2 && r.items[0].filename === 'Q3 report.txt' && r.items[1].filename === 'data.csv' && r.items[1].caption === 'the numbers' && r.items[0].size === REPORT.length,
      'show_file with several paths: the person sees each file\'s own name', JSON.stringify(r));
    const dl = r && r.items ? chatMedia.locateFile(F, r.items[0].id) : null;
    ok(dl && dl.name === 'Q3 report.txt' && sha(readFileSync(dl.file)) === sha(REPORT) && dl.file.startsWith(join(mediaDir, 'pc')), 'the download is the PC\'s bytes, under that name, from the chat\'s media area', JSON.stringify(dl));
    ok(readFileSync(reportPath, 'utf8') === 'THE SERVER\'S OWN FILE\n' && slotsOf(F).length === 2, 'the server\'s file at that path was not used; the two copies stay while the chat can offer them');
    // While a file of some size is on its way, the chat says so: one line, rewritten, gone when it is here.
    {
      const first = seenF.find(x => /^Sending Q3 report\.txt from Files PC: /.test(x.text || ''));
      ok(!!first && seenF.some(x => /^Sending Q3 report\.txt from Files PC: \d+ of 9 KB$/.test(x.text || '')), 'a file on its way from the PC is said in the chat, with how far it is', seenF.map(x => x.text).filter(Boolean).slice(0, 4).join(' | '));
      ok(!!first && seenF.filter(x => x.kind === 'notice' && /^Sending /.test(x.text || '')).length === 1 && seenF.some(x => x.id === first.id && x.kind === 'gone')
        && !(ui.history(F).messages || []).some(m => /^Sending /.test(m.text || '')), 'as one line that is rewritten, and taken away when the file is here');
      ok(!seenF.some(x => /data\.csv|shot\.png/.test(x.text || '')), 'a small file says nothing: it is there at once');
    }

    // send_photo_to_user, send_file_to_user, media_add_path.
    r = (await callFrom(pc, 'send_photo_to_user', { path: shot, caption: 'look' })).result;
    ok(r && r.ok && r.name === 'shot.png' && r.sha === sha(PNG_PC), 'send_photo_to_user: the PC\'s picture, by its own name', JSON.stringify(r));
    r = (await callFrom(pc, 'send_file_to_user', { path: reportPath })).result;
    ok(r && r.ok && r.name === 'Q3 report.txt' && r.sha === sha(REPORT), 'send_file_to_user: the PC\'s file, by its own name', JSON.stringify(r));
    // (Where the copy is, is what the tool was given: its answer to a chat on a PC names no place on the server.)
    const linked = seenByTools[seenByTools.length - 1].args.path;
    ok(r.linkedPath === '(a file on the server)' && linked.startsWith(join(mediaDir, 'pc')) && existsSync(linked) && slotsOf(F).length === 3, 'its copy stays for as long as the half-hour link it hands out', JSON.stringify({ linked, said: r.linkedPath }));
    ok(!!(await until(() => !existsSync(linked), 4000)) && slotsOf(F).length === 2, 'and goes after that');
    r = (await callFrom(pc, 'media_add_path', { path: reportPath })).result;
    ok(r && r.ok && r.item.originalName === 'Q3 report.txt' && r.sha === sha(REPORT), 'media_add_path: the PC\'s file in the media library, under its own name', JSON.stringify(r));
    ok(slotsOf(F).length === 2, 'nothing of those calls is left behind');

    // skill_install: a folder comes as a tar of what is in it; a .zip as a file.
    const skillSrc = join(dir, 'pc-skill', 'my-skill');
    mkdirSync(join(skillSrc, 'reference'), { recursive: true });
    writeFileSync(join(skillSrc, 'SKILL.md'), '---\nname: my-skill\ndescription: made on the PC\n---\nBody\n');
    writeFileSync(join(skillSrc, 'reference', 'notes.md'), 'notes\n');
    const tarParts = [];
    await writeTar(skillSrc, ['SKILL.md', 'reference/notes.md'], async (b) => { tarParts.push(Buffer.from(b)); });
    disk.set('/pc/skills/my-skill', { bytes: Buffer.concat(tarParts), name: 'my-skill', folder: true });
    r = (await callFrom(pc, 'skill_install', { path: '/pc/skills/my-skill', scope: 'user' })).result;
    ok(r && r.ok && r.kind === 'folder' && r.name === 'my-skill' && r.files.join() === 'SKILL.md,reference/notes.md' && /made on the PC/.test(r.skillMd), 'skill_install with a folder on the PC: the tool gets the folder, by its name, with what is in it', JSON.stringify(r));
    const skillNeed = needs[needs.length - 1];
    ok(skillNeed.folder === true && skillNeed.max === SKILL_LIMITS.upload && skillNeed.folderMax === SKILL_LIMITS.unpacked, 'the PC was told a folder will do, and both of the tool\'s limits');
    disk.set('pack.zip', { bytes: Buffer.from('PK\u0003\u0004 not much of a zip'), name: 'pack.zip' });
    r = (await callFrom(pc, 'skill_install', { path: 'pack.zip' })).result;
    ok(r && r.ok && r.kind === 'file' && r.name === 'pack.zip', 'skill_install with an archive on the PC', JSON.stringify(r));
    r = (await callFrom(pc, 'skill_install', { url: 'https://github.com/a/b' })).result;
    ok(r && r.ok && seenByTools[seenByTools.length - 1].args.url === 'https://github.com/a/b', 'skill_install with a url names no file: nothing is asked of the PC');
    ok(slotsOf(F).length === 2, 'and nothing of the skill calls is left behind');

    // Over the limit: refused on the PC, with the tool's own words, before a byte is sent.
    const before = pc.sentPieces;
    disk.set('big.png', { bytes: PNG_PC, name: 'big.png', claims: 11 * 1024 * 1024 });
    r = (await callFrom(pc, 'show_image', { path: 'big.png' })).result;
    ok(r && !r.ok && r.error === 'big.png is 11 MB; the limit for image is 10 MB.' && pc.sentPieces === before, 'a file over the tool\'s limit: the tool\'s own words, and nothing was sent', JSON.stringify(r));
    disk.set('huge.bin', { bytes: REPORT, name: 'huge.bin', claims: 3 * 1024 * 1024 * 1024 });
    r = (await callFrom(pc, 'show_file', { path: 'huge.bin' })).result;
    ok(r && !r.ok && /huge\.bin is 3072 MB; the limit for a file is 2048 MB\./.test(r.error), 'a 3 GB file is refused, not uploaded', JSON.stringify(r));
    r = (await callFrom(pc, 'send_photo_to_user', { path: 'big.png' })).result;
    ok(r && !r.ok && r.error === 'That image is 11.0 MB; Telegram\'s limit for photos is 10 MB.', 'send_photo_to_user over its limit: its own words', JSON.stringify(r));
    disk.set('/pc/skills/fat', { bytes: Buffer.alloc(10), name: 'fat', folder: true, claims: SKILL_LIMITS.unpacked + 1 });
    r = (await callFrom(pc, 'skill_install', { path: '/pc/skills/fat' })).result;
    ok(r && !r.ok && r.error === 'That folder is too large to install as a skill', 'a skill folder over its limit: its own words', JSON.stringify(r));
    // A PC that sends more than it may is cut off here.
    const tooMuch = Buffer.alloc(chatMedia.LIMITS.image + 5000, 1);
    disk.set('liar.png', { bytes: tooMuch, name: 'liar.png', lies: true });
    const callsBefore = seenByTools.length;
    r = (await callFrom(pc, 'show_image', { path: 'liar.png' })).result;
    ok(r && !r.ok && /liar\.png is 10 MB; the limit for image is 10 MB\./.test(r.error) && seenByTools.length === callsBefore && slotsOf(F).length === 2, 'a PC that sends past the limit anyway is stopped; the tool is not run and nothing is kept', JSON.stringify(r));

    // A skill folder just under its limit. The limit is on the files; the tar
    // that carries them is larger (a header and padding for each), and used
    // to be refused for it.
    {
      pcLimitOverrides.skill = { folderBytes: 3000 };
      const mk = async (name, dataBytes) => {
        const d = join(dir, 'pc-skill', name);
        mkdirSync(d, { recursive: true });
        writeFileSync(join(d, 'SKILL.md'), '---\nname: x\ndescription: y\n---\n');
        writeFileSync(join(d, 'data.bin'), Buffer.alloc(dataBytes, 4));
        const parts = [];
        await writeTar(d, ['SKILL.md', 'data.bin'], async (b) => { parts.push(Buffer.from(b)); });
        return { tar: Buffer.concat(parts), files: statSync(join(d, 'SKILL.md')).size + dataBytes };
      };
      const under = await mk('just-under', 2900);
      ok(under.files < 3000 && under.tar.length > 3000, 'a folder whose files are under the limit makes a tar that is over it', `${under.files} / ${under.tar.length}`);
      disk.set('/pc/skills/just-under', { bytes: under.tar, name: 'just-under', folder: true, claims: under.files });
      r = (await callFrom(pc, 'skill_install', { path: '/pc/skills/just-under' })).result;
      ok(r && r.ok && r.kind === 'folder' && r.files.join() === 'SKILL.md,data.bin' && needs[needs.length - 1].folderMax === 3000, 'a skill folder just under the limit is taken: the tar may be larger than the files it carries', JSON.stringify(r));
      // A PC that says its files are under the limit when they are not: measured here, once unpacked.
      const over = await mk('says-under', 3400);
      disk.set('/pc/skills/says-under', { bytes: over.tar, name: 'says-under', folder: true, claims: 2900 });
      const ranBefore = seenByTools.length;
      r = (await callFrom(pc, 'skill_install', { path: '/pc/skills/says-under' })).result;
      ok(r && !r.ok && r.error === 'That folder is too large to install as a skill' && seenByTools.length === ranBefore, 'the files are measured on the server too: a folder over the limit is refused whatever the PC said', JSON.stringify(r));
      delete pcLimitOverrides.skill;
      ok(slotsOf(F).length === 2, 'and nothing of either is kept');
    }

    // An empty file, for a tool that refuses one: refused before the tool runs, as the PC knows the file.
    {
      disk.set('empty.png', { bytes: Buffer.alloc(0), name: 'empty.png' });
      const ranBefore = seenByTools.length;
      r = (await callFrom(pc, 'show_image', { path: 'empty.png' })).result;
      ok(r && !r.ok && r.error === 'empty.png is empty on Files PC.' && seenByTools.length === ranBefore, 'an empty file on the PC: said of the PC\'s file, and the tool is not run', JSON.stringify(r));
      r = (await callFrom(pc, 'send_photo_to_user', { path: 'empty.png' })).result;
      ok(r && !r.ok && r.error === 'empty.png is empty on Files PC.', 'the same for send_photo_to_user', JSON.stringify(r));
      r = (await callFrom(pc, 'media_add_path', { path: 'empty.png' })).result;
      ok(r && r.ok && r.item.originalName === 'empty.png' && r.item.size === 0, 'a tool that takes an empty file still gets it', JSON.stringify(r));
      // A tool whose own error names its input: the PC's path is what is said, not the copy's place here.
      r = (await callFrom(pc, 'media_add_path', { path: reportPath, name: 'refuse-naming-the-input' })).result;
      ok(r && !r.ok && r.error === `Not a file: ${reportPath}`, 'an error from the tool that names its input names the file as the PC knows it', JSON.stringify(r));
      ok(slotsOf(F).length === 2, 'and nothing of those is kept');
    }

    // Missing, unreadable, a folder where a file is wanted: each names the file and the PC.
    r = (await callFrom(pc, 'show_image', { path: 'nope.png' })).result;
    ok(r && !r.ok && r.error === '/pc/work/nope.png does not exist on Files PC.', 'a path that does not exist on the PC: said so, naming it', JSON.stringify(r));
    disk.set('/root/secret.png', { error: 'unreadable', detail: 'permission denied', resolved: '/root/secret.png' });
    r = (await callFrom(pc, 'show_file', { path: '/root/secret.png' })).result;
    ok(r && !r.ok && r.error === '/root/secret.png could not be read on Files PC: permission denied', 'a file the PC cannot read: the file, the PC and why', JSON.stringify(r));
    disk.set('adir', { bytes: Buffer.alloc(4), name: 'adir', folder: true });
    r = (await callFrom(pc, 'show_file', { path: 'adir' })).result;
    ok(r && !r.ok && r.error === 'adir is a folder on Files PC, not a file.', 'a folder where a file is wanted', JSON.stringify(r));
    r = (await callFrom(pc, 'show_file', { paths: ['notes/data.csv', 'nope.txt'] })).result;
    ok(r && !r.ok && /^Item 2: .*nope\.txt does not exist on Files PC\.$/.test(r.error) && slotsOf(F).length === 2, 'one bad path of several fails the call (which item), and the good one\'s copy is not kept', JSON.stringify(r));
    r = (await callFrom(pc, 'show_image', { paths: Array.from({ length: 9 }, () => shot) })).result;
    ok(r && !r.ok && /^At most 8 in one call; you gave 9\./.test(r.error), 'more than the tool takes: refused before anything is fetched', JSON.stringify(r));
    // A path that is not a string is not something to open anywhere.
    r = (await callFrom(pc, 'show_file', { path: 12345, paths: 'x' })).result;
    const odd = seenByTools[seenByTools.length - 1].args;
    ok(r && !r.ok && !('path' in odd) && Array.isArray(odd.paths) && odd.paths.length === 0, 'a path that is not a string never reaches the tool', JSON.stringify(odd));

    // An older worker cannot send files: the tool is not run, and the server's file is not used in its place.
    const oldChat = await ui.create('proj', { where: `worker:${k1.id}`, sessionMode: 'new' });
    await until(() => big.of('chat.spawn', oldChat.id)[0]);
    big.send({ type: 'chat.started', chat: oldChat.id, pid: 502 });
    await until(() => svc.chats.view(oldChat.id)?.state === 'running');
    const ran = seenByTools.length;
    r = (await callFrom(big, 'show_image', { path: shot }, oldChat.id)).result;
    ok(r && !r.ok && /^show_image needs the worker on Big PC to be updated: it cannot send files from the PC yet\./.test(r.error), 'an older worker: a clear message to update it', JSON.stringify(r));
    ok(seenByTools.length === ran && !big.of('mcp.need').length && !existsSync(join(dir, 'data', 'chat-media', oldChat.id)) && sha(readFileSync(shot)) === sha(PNG_SERVER),
      'the tool was not run, the PC was asked nothing, and the server\'s file at that path was not shown in its place');
    r = (await callFrom(big, 'kanban_list', {}, oldChat.id)).result;
    ok(r && r.ok, 'its other tools work as before');
    ui.close(oldChat.id);

    // The link drops while a file is on its way: after the reconnect the call
    // carries on from the byte the server has, and the tool runs once.
    disk.set('long.txt', { bytes: REPORT, name: 'long.txt' });
    const toolRuns = seenByTools.length;
    const needsBefore = needs.length;
    dropAfter = pc.sentPieces + 2;
    const req = `f${++reqN}`;
    pc.send({ type: 'mcp.call', chat: F, req, tool: 'show_file', args: { path: 'long.txt' } });
    await until(() => pc.closed, 5000);
    dropAfter = 0;
    ok(pc.closed && seenByTools.length === toolRuns, 'the link dropped after two pieces; the tool has not run');
    await until(() => !svc.list().workers.find(w => w.id === k5.id).online);
    // It comes back still running the chat (as a real worker says in its hello).
    pc = pcWorker(k5.key, [{ chat: F, running: true, outBytes: 0 }]);
    await pc.ready; await until(() => pc.of('welcome')[0]);
    // The worker sends its unanswered call again, with the same req.
    pc.send({ type: 'mcp.call', chat: F, req, tool: 'show_file', args: { path: 'long.txt' } });
    const res = await until(() => pc.of('mcp.result').find(m => m.req === req), 8000);
    const again = needs.slice(needsBefore);
    ok(!!res && res.result.ok && again.length === 2 && again[0].from === 0 && again[1].from === 2 * PIECE, 'after the reconnect the file is asked for from the byte the server has, not from the start', JSON.stringify(again.map(n => n.from)));
    const got = res ? chatMedia.locateFile(F, res.result.items[0].id) : null;
    ok(got && sha(readFileSync(got.file)) === sha(REPORT) && got.name === 'long.txt', 'the file is whole');
    await sleep(100);
    ok(seenByTools.length === toolRuns + 1 && pc.of('mcp.result').filter(m => m.req === req).length >= 1, 'and the tool ran once, not twice');
    // The same call a third time (its answer was lost): answered again, not run again.
    pc.send({ type: 'mcp.call', chat: F, req, tool: 'show_file', args: { path: 'long.txt' } });
    await sleep(200);
    ok(seenByTools.length === toolRuns + 1 && needs.length === needsBefore + 2, 'the same call sent yet again is answered from what was done: no new upload, no second run');

    // A piece sent twice is taken once; a piece from further on makes the server ask again.
    {
      const odd2 = fakeWorker(k5.key, { caps: ['info', 'terminal', 'pause', 'jobs', 'chats', 'source-errors', 'mcp-files'], chats: [{ chat: F, running: true, outBytes: 0 }] });
      pc.ws.close();
      await until(() => pc.closed);
      await odd2.ready; await until(() => odd2.of('welcome')[0]);
      const rq = `f${++reqN}`;
      const bytes = Buffer.from('0123456789abcdefghij');
      odd2.send({ type: 'mcp.call', chat: F, req: rq, tool: 'show_file', args: { path: 'odd.txt' } });
      const n1 = await until(() => odd2.of('mcp.need').find(m => m.req === rq));
      const piece = (off, len, last) => odd2.send({ type: 'mcp.file', req: rq, id: n1.id, off, b64: bytes.subarray(off, off + len).toString('base64'), last, size: bytes.length, name: 'odd.txt' });
      piece(0, 5, false); piece(0, 5, false);          // twice
      piece(15, 5, true);                               // skipping 5..15
      const n2 = await until(() => odd2.of('mcp.need').filter(m => m.req === rq)[1]);
      ok(n2 && n2.from === 5, 'a piece from further on (something was lost): the server asks again from what it has', JSON.stringify(n2));
      piece(5, 15, true);
      const rr = await until(() => odd2.of('mcp.result').find(m => m.req === rq), 5000);
      const f2 = rr && rr.result.ok ? chatMedia.locateFile(F, rr.result.items[0].id) : null;
      ok(f2 && readFileSync(f2.file, 'utf8') === '0123456789abcdefghij', 'a piece sent twice is taken once: the file is exact', JSON.stringify(rr && rr.result));
      // A file that arrives shorter than it said.
      const rq2 = `f${++reqN}`;
      odd2.send({ type: 'mcp.call', chat: F, req: rq2, tool: 'show_file', args: { path: 'short.txt' } });
      const n3 = await until(() => odd2.of('mcp.need').find(m => m.req === rq2));
      odd2.send({ type: 'mcp.file', req: rq2, id: n3.id, off: 0, b64: Buffer.from('abc').toString('base64'), last: true, size: 10, name: 'short.txt' });
      const r3 = await until(() => odd2.of('mcp.result').find(m => m.req === rq2), 5000);
      ok(r3 && !r3.result.ok && /short\.txt arrived incomplete from Files PC \(3 of 10 bytes\)/.test(r3.result.error), 'a file that arrives shorter than it said is refused', JSON.stringify(r3 && r3.result));
      // The chat ends while a file is awaited: the call fails, nothing is kept.
      const rq3 = `f${++reqN}`;
      const slotsBefore = slotsOf(F).length;
      odd2.send({ type: 'mcp.call', chat: F, req: rq3, tool: 'show_file', args: { path: 'never.txt' } });
      await until(() => odd2.of('mcp.need').find(m => m.req === rq3));
      ok(slotsOf(F).length === slotsBefore + 1, 'while a file is awaited its place is held');
      ui.close(F);
      // The PC stops its claude and says so.
      await until(() => odd2.of('chat.kill', F)[0], 3000);
      odd2.send({ type: 'chat.exit', chat: F, code: 0 });
      await until(() => svc.chats.view(F)?.state === 'ended', 5000);
      const gone = await until(() => odd2.of('mcp.result').find(m => m.req === rq3), 3000);
      ok(svc.chats.view(F)?.state === 'ended' && slotsOf(F).length === slotsBefore && gone && !gone.result.ok && /chat ended before the file arrived/.test(gone.result.error),
        'the chat ends while a file is awaited: the call fails and what was held for it is let go', JSON.stringify(gone && gone.result));
      try { odd2.ws.close(); } catch { /* gone */ }
    }

    // No answer to any of the calls above names the copy's place on this server.
    const errors = answers.filter(a => a && !a.ok).map(a => String(a.error || ''));
    ok(errors.length >= 12 && !errors.some(e => /chat-media|[\\/]pc[\\/][0-9a-f]{16}/.test(e)), 'no error from a path tool in a PC chat shows where the server keeps its copy',
      `${errors.length} errors; ${errors.filter(e => /chat-media|[\\/]pc[\\/][0-9a-f]{16}/.test(e)).join(' | ')}`);

    // A file that takes over an hour to arrive is not tidied away while it
    // is still coming: another call of the same chat ending meanwhile used
    // to remove its place (judged by when the upload STARTED).
    {
      const slow = fakeWorker(k5.key, { caps: ['info', 'terminal', 'pause', 'jobs', 'chats', 'source-errors', 'mcp-files'] });
      await slow.ready; await until(() => slow.of('welcome')[0]);
      const sc = await ui.create('proj', { where: `worker:${k5.id}`, sessionMode: 'new' });
      await until(() => slow.of('chat.spawn', sc.id)[0]);
      slow.send({ type: 'chat.started', chat: sc.id, pid: 503 });
      await until(() => svc.chats.view(sc.id)?.state === 'running');
      const bytes = Buffer.from('a long upload, piece by piece');
      const piece = (rq, id, off, len, last, name) => slow.send({ type: 'mcp.file', req: rq, id, off, b64: bytes.subarray(off, off + len).toString('base64'), last, size: bytes.length, name });
      slow.send({ type: 'mcp.call', chat: sc.id, req: 'slowA', tool: 'show_file', args: { path: 'slow.bin' } });
      const nA = await until(() => slow.of('mcp.need').find(m => m.req === 'slowA'));
      piece('slowA', nA.id, 0, 6, false, 'slow.bin');
      const pcDir = join(dir, 'data', 'chat-media', sc.id, 'pc');
      const slotA = await until(() => { try { return readdirSync(pcDir).find(sl => existsSync(join(pcDir, sl, '.part')) && statSync(join(pcDir, sl, '.part')).size === 6); } catch { return null; } });
      // It started 61 minutes ago; its last piece came just now.
      const then = new Date(Date.now() - 61 * 60 * 1000);
      utimesSync(join(pcDir, slotA), then, then);
      // Another call of the same chat comes and goes meanwhile.
      slow.send({ type: 'mcp.call', chat: sc.id, req: 'quickB', tool: 'media_add_path', args: { path: 'quick.txt' } });
      const nB = await until(() => slow.of('mcp.need').find(m => m.req === 'quickB'));
      slow.send({ type: 'mcp.file', req: 'quickB', id: nB.id, off: 0, b64: Buffer.from('quick').toString('base64'), last: true, size: 5, name: 'quick.txt' });
      const rB = await until(() => slow.of('mcp.result').find(m => m.req === 'quickB'), 5000);
      ok(rB && rB.result.ok && existsSync(join(pcDir, slotA, '.part')), 'a file still arriving is left alone when another call of the chat ends, however long ago it started', JSON.stringify(rB && rB.result));
      piece('slowA', nA.id, 6, bytes.length - 6, true, 'slow.bin');
      const rA = await until(() => slow.of('mcp.result').find(m => m.req === 'slowA'), 5000);
      const fA = rA && rA.result.ok ? chatMedia.locateFile(sc.id, rA.result.items[0].id) : null;
      ok(fA && readFileSync(fA.file, 'utf8') === bytes.toString(), 'and the upload completes', JSON.stringify(rA && rA.result));
      // One that stopped arriving long ago IS left behind, and goes.
      const dead = chatMedia.pcFileSlot(sc.id);
      writeFileSync(join(dead, '.part'), 'half');
      const long = new Date(Date.now() - 2 * 3600e3);
      utimesSync(join(dead, '.part'), long, long); utimesSync(dead, long, long);
      ok(chatMedia.prunePcFiles(sc.id) === 1 && !existsSync(dead), 'an upload that stopped arriving over an hour ago is removed');
      // The ceiling on a chat's copies does not take one that is still arriving either.
      const arriving = chatMedia.pcFileSlot(sc.id);
      writeFileSync(join(arriving, '.part'), Buffer.alloc(4000));
      utimesSync(join(arriving, '.part'), new Date(Date.now() - 60e3), new Date(Date.now() - 60e3)); utimesSync(arriving, new Date(Date.now() - 60e3), new Date(Date.now() - 60e3));
      const newer = chatMedia.pcFileSlot(sc.id);
      writeFileSync(join(newer, 'new.bin'), Buffer.alloc(4000));
      chatMedia.prunePcFiles(sc.id, { maxBytes: 100 });
      ok(existsSync(arriving) && existsSync(newer), 'nor is it taken to make room');
      chatMedia.dropPcFile(arriving); chatMedia.dropPcFile(newer);
      ui.close(sc.id);
      try { slow.ws.close(); } catch { /* gone */ }
    }

    // Copies that nothing refers to any more do not pile up; show_file's go with the chat's media.
    const kept = slotsOf(F);
    ok(kept.length >= 2 && chatMedia.prunePcFiles(F) === 0, 'copies a show_file download points at are kept');
    const orphan = chatMedia.pcFileSlot(F);
    writeFileSync(join(orphan, 'left.bin'), 'x');
    ok(chatMedia.prunePcFiles(F) === 0 && existsSync(orphan), 'a young copy is left alone (a call may be using it)');
    // Its age is that of the newest thing in it: the folder alone being old is not enough.
    const old = new Date(Date.now() - 2 * 3600e3); utimesSync(orphan, old, old);
    ok(chatMedia.prunePcFiles(F) === 0 && existsSync(orphan), 'nor one whose file was written lately, however old its folder');
    utimesSync(join(orphan, 'left.bin'), old, old); utimesSync(orphan, old, old);
    ok(chatMedia.prunePcFiles(F) === 1 && !existsSync(orphan) && slotsOf(F).length === kept.length, 'one that nothing refers to and is over an hour old is removed');
    ok(!chatMedia.dropPcFile(join(dir, 'data')) && !chatMedia.dropPcFile(mediaDir) && existsSync(mediaDir), 'only a copy\'s own folder can be removed that way');
    // One chat's copies have a ceiling on this server's disk: past it the oldest offered files go, never the newest.
    {
      // Newest by the last thing written in it, as the server judges it.
      const sizes = slotsOf(F).map(sl => { const d = join(mediaDir, 'pc', sl); return { sl, t: Math.max(statSync(d).mtimeMs, ...readdirSync(d).map(f => statSync(join(d, f)).mtimeMs)) }; }).sort((a, b) => b.t - a.t);
      const newest = sizes[0];
      const went = chatMedia.prunePcFiles(F, { maxBytes: 0 });
      ok(sizes.length >= 3 && went === sizes.length - 1 && slotsOf(F).join() === newest.sl, 'past the ceiling for one chat, the oldest copies go and the newest stays', `${went} of ${sizes.length}`);
      const goneRef = Object.entries(JSON.parse(readFileSync(join(mediaDir, 'files.json'), 'utf8'))).find(([, v]) => !existsSync(v.path));
      ok(!!goneRef && chatMedia.locateFile(F, goneRef[0]).gone === true, 'a download whose copy went says the file is no longer there');
    }
    chatMedia.sweep(Date.now() + 46 * 24 * 3600e3);
    ok(!existsSync(mediaDir), 'when the chat\'s media goes, the copies its downloads pointed at go with it');
  } catch (err) {
    ok(false, 'the checks of files a PC chat names ran', err.stack || err);
  } finally {
    pathToolStub = null;
    try { pc.ws.close(); } catch { /* gone */ }
  }
}

// ── A notice from the PC in a chat: a line, never an error ──
{
  const r = await ui.create('proj', { where: `worker:${k1.id}`, sessionMode: 'resume', resumeId: '99999999-0000-0000-0000-000000000000' });
  ok(r.ok, 'a chat on the PC resuming a conversation the PC may not have', JSON.stringify(r));
  const sp = await until(() => big.of('chat.spawn', r.id)[0]);
  ok(sp && sp.resumeSessionId === '99999999-0000-0000-0000-000000000000', 'chat.spawn names the conversation to resume');
  big.send({ type: 'chat.started', chat: r.id, pid: 7 });
  big.send({ type: 'chat.notice', chat: r.id, text: 'This PC did not have that conversation; starting a new one.' });
  const n = await until(() => (ui.history(r.id)?.messages || []).find(m => m.kind === 'notice' && /did not have that conversation/.test(m.text)));
  ok(!!n && /Big PC/.test(n.text), 'chat.notice: shown in the chat as a notice line, with the PC\'s name', n && n.text);
  const init = await until(() => { const t = stdinOf(big, r.id); return t.includes('"subtype":"initialize"') ? t : null; });
  let o = 0;
  o = out(big, r.id, o, { type: 'control_response', response: { subtype: 'success', request_id: JSON.parse(init.split('\n')[0]).request_id, response: { commands: [], models: [] } } });
  o = out(big, r.id, o, { type: 'system', subtype: 'init', session_id: 'abcdefab-1111-2222-3333-444444444444', model: 'opus', tools: [] });
  await until(() => ui.history(r.id).sessionId === 'abcdefab-1111-2222-3333-444444444444');
  ok(ui.history(r.id).sessionId === 'abcdefab-1111-2222-3333-444444444444' && !ui.history(r.id).messages.some(m => m.kind === 'error'), 'starting fresh there is not an error: the new conversation\'s id is taken');
  ok(svc.chats.view(r.id).notice && ui.list().find(x => x.id === r.id).status === 'running', 'the chat carries on (and its record keeps the notice)');
  ui.close(r.id);
  await until(() => big.of('chat.kill', r.id).length);
}

// ── Terminal mode on a PC: claude-terminals.js through the pty adapter ──
{
  const { createClaudeTerminals } = await import('../src/claude-terminals.js');
  const terms = createClaudeTerminals({ apiUrl: base, apiKey: INTERNAL });
  const refusedFirst = await terms.create('proj', { where: `worker:${k1.id}` });
  ok(!refusedFirst.ok && /cannot run terminals on a PC/.test(refusedFirst.error), 'no launcher: a terminal on a PC is refused', refusedFirst.error);
  terms.setRemote({ launch: (w, o) => svc.chats.launchPty(w, o), status: (w, id) => svc.chats.status(w, id) });
  const states = []; terms.onRemoteState((id, st) => states.push(st));
  const metas = []; terms.onMeta((id) => metas.push(id));
  const bad = await terms.create('proj', { where: 'elsewhere' });
  ok(!bad.ok && /Unknown place/.test(bad.error), 'an unknown place is refused');
  const t = await terms.create('proj', { where: `worker:${k1.id}`, cols: 100, rows: 40, sessionMode: 'resume', resumeId: 'aaaa1111-bbbb-cccc-dddd-eeeeeeeeeeee', skipPermissions: true });
  ok(t.ok, 'Claude in a terminal on the PC is created', JSON.stringify(t));
  const T = t.id;
  const sp = await until(() => big.of('chat.spawn', T)[0]);
  ok(sp && sp.pty && sp.pty.cols === 100 && sp.pty.rows === 40 && !sp.command, 'chat.spawn with pty {cols, rows}: claude in a pseudo-terminal there', JSON.stringify(sp && sp.pty));
  ok(sp && sp.args[0] === '--resume' && sp.args.includes('aaaa1111-bbbb-cccc-dddd-eeeeeeeeeeee') && sp.resumeSessionId === 'aaaa1111-bbbb-cccc-dddd-eeeeeeeeeeee' && sp.args.includes('--dangerously-skip-permissions') && !sp.args.includes('--output-format') && !sp.args.includes('claude'), 'its args are claude\'s own (interactive, resume named), no shell, no stream-json', JSON.stringify(sp && sp.args).slice(0, 300));
  ok(sp && sp.source === 'git' && sp.git.commit === headSha, 'the same code preparation as a chat (git source, the server\'s commit)');
  ok(sp && sp.env.CRUNDI_CHAT_ID === T && !sp.env.CRUNDI_API_KEY && !sp.env.CRUNDI_TERMINAL_ID && !sp.env.CRUNDI_API_URL, 'env: the terminal\'s id as its chat id, no API key, no hook id', JSON.stringify(sp && sp.env));
  ok(!existsSync(join(proj, '.mcp.json')) && !existsSync(join(proj, '.claude', 'settings.local.json')), 'no .mcp.json or hooks config written into the server\'s checkout');
  let l = terms.list().find(x => x.id === T);
  ok(l && l.where === `worker:${k1.id}` && l.pc && l.pc.name === 'Big PC' && l.pc.online && l.status === 'running', 'the terminal list says where it runs', JSON.stringify(l));
  ok(terms.meta(T).where === `worker:${k1.id}`, 'its meta keeps where (a parked pane comes back there)');
  terms.write(T, 'early');
  await sleep(80);
  ok(big.of('chat.in', T).length === 0, 'keystrokes wait for chat.started');
  big.send({ type: 'chat.started', chat: T, pid: 99 });
  const typed = await until(() => { const x = stdinOf(big, T); return x.includes('early') ? x : null; });
  ok(!!typed, 'then they reach the PC (chat.in)');
  ok(await until(() => big.of('chat.resize', T).length === 0 ? true : null), 'no resize sent while the size is what it started with');
  terms.resize(T, 132, 50);
  const rz = await until(() => big.of('chat.resize', T)[0]);
  ok(rz && rz.cols === 132 && rz.rows === 50, 'resize: chat.resize {cols, rows}', JSON.stringify(rz));
  const seen = [];
  terms.on(T, (d) => seen.push(d));
  await sleep(700);   // past the echo window after the typing
  // A multi-byte character split across two chat.out messages.
  const bytes = Buffer.from('héllo \x1b[1mworld\x1b[0m\r\n', 'utf8');
  let toff = 0;
  for (const piece of [bytes.subarray(0, 2), bytes.subarray(2)]) { big.send({ type: 'chat.out', chat: T, stream: 'stdout', off: toff, b64: piece.toString('base64') }); toff += piece.length; }
  const got = await until(() => { const x = seen.join(''); return x.includes('héllo') ? x : null; });
  ok(!!got && !got.includes('�'), 'output: the terminal\'s bytes, a character split across messages kept whole', JSON.stringify(seen));
  ok(terms.getScrollback(T).includes('héllo'), 'and kept in the scrollback');
  ok(states.includes('working'), 'output flowing: working (its state comes from its output)', JSON.stringify(states));
  big.send({ type: 'chat.notice', chat: T, text: 'This PC did not have that conversation; starting a new one.' });
  await until(() => terms.list().find(x => x.id === T)?.notice);
  l = terms.list().find(x => x.id === T);
  ok(/did not have that conversation/.test(l.notice) && metas.includes(T) && /\[Crundi\] Big PC: This PC did not have/.test(seen.join('')), 'chat.notice: in the pane\'s bar (list notice) and as a line on its screen', JSON.stringify(l.notice));
  // The PC goes away and comes back: output picks up from the byte it stopped at.
  big.ws.close();
  await until(() => !svc.isOnline(k1.id));
  ok(terms.remoteChanged() >= 1 && terms.list().find(x => x.id === T).pc.online === false, 'the PC goes away: the pane shows it offline');
  terms.write(T, 'while-away');
  big = fakeWorker(k1.key, { chats: [{ chat: T, running: true, outBytes: toff + 5 }] });
  await big.ready;
  const at = await until(() => big.of('chat.attach', T)[0]);
  ok(at && at.from === toff, 'back: chat.attach from the byte the server has', JSON.stringify(at));
  const rz2 = await until(() => big.of('chat.resize', T)[0]);
  ok(rz2 && rz2.cols === 132 && rz2.rows === 50, 'back: its size is sent again (a resize may have been missed)');
  ok(!!(await until(() => stdinOf(big, T).includes('while-away'))), 'keystrokes typed while it was away are delivered');
  big.send({ type: 'chat.out', chat: T, stream: 'stdout', off: toff, b64: Buffer.from('again\r\n').toString('base64') });
  await until(() => seen.join('').includes('again'));
  ok(seen.join('').split('héllo').length === 2, 'nothing doubled after the attach');
  ok(terms.list().find(x => x.id === T).pc.online === true, 'and online again');
  await sleep(4300);
  ok(states[states.length - 1] === 'idle', 'quiet for a while: idle', JSON.stringify(states));
  // Bring changes back works for a terminal as for a chat.
  const pulling = svc.chats.pull(T);
  const pr = await until(() => big.of('chat.pull', T)[0]);
  big.send({ type: 'chat.patch', chat: T, req: pr.req, b64: '' });
  const pres = await pulling;
  ok(pres.ok && pres.branch === pullBranch('Big PC', T), 'Bring changes back: a terminal\'s work comes back like a chat\'s', JSON.stringify(pres));
  big.send({ type: 'chat.exit', chat: T, code: 0 });
  await until(() => terms.list().find(x => x.id === T)?.status === 'exited');
  ok(terms.list().find(x => x.id === T).status === 'exited' && /Process exited with code 0/.test(seen.join('')) && states[states.length - 1] === 'idle', 'chat.exit: the terminal ends');
  terms.close(T);
  // Empty Shell on a PC: the PC's login shell, the same way.
  const sh = await terms.create('proj', { where: `worker:${k1.id}`, shell: true, cols: 90, rows: 30 });
  ok(sh.ok, 'an Empty Shell on the PC', JSON.stringify(sh));
  const ssp = await until(() => big.of('chat.spawn', sh.id)[0]);
  ok(ssp && ssp.command === 'shell' && ssp.args.length === 0 && ssp.pty && ssp.pty.cols === 90 && ssp.source === 'git', 'chat.spawn command "shell": a shell there, no claude args, the same folder preparation', JSON.stringify(ssp && { command: ssp.command, args: ssp.args, pty: ssp.pty }));
  big.send({ type: 'chat.started', chat: sh.id, pid: 5 });
  await sleep(50);
  terms.close(sh.id);
  ok(!!(await until(() => big.of('chat.kill', sh.id)[0])), 'closing the pane ends it on the PC (chat.kill)');
  const ex = await terms.create('proj', { where: `worker:${k1.id}`, command: 'ls' });
  ok(!ex.ok, 'a raw command is not a terminal on a PC (worker_run is)');
}

// ── Offline: refused, and a chat whose PC is away is closed here and stopped there later ──
{
  big.ws.close();
  await until(() => !svc.isOnline(k1.id));
  const r = await ui.create('proj', { where: `worker:${k1.id}` });
  ok(!r.ok && /offline/.test(r.error), 'an offline PC: refused', r.error);
}

// ─── What a tool's ANSWER names, for a chat on a PC ───
// The tools run on the server, so an answer that names a file named one on the
// SERVER's disk: media_get and media_list gave a path in the server's media
// store, worker_run / worker_job the server's artifacts file and log, the
// widget tools the server's .crundi/widgets/<id>/, skill_get and list_services
// a folder there. The chat's own file tools run on the PC, where none of those
// exist (or, worse, where something else is at that path). Now: a file the
// chat is meant to open is SENT to the PC (worker cap "mcp-give") and the
// answer names where it is there; a widget's folder is brought UP from the PC
// before a widget tool reads it (cap "widget-files"); and no answer names a
// place on the server.
{
  const { PC_GIVE_LIMITS, CAP_MCP_GIVE, CAP_WIDGET_FILES } = await import('../src/workers-chats.js');
  const chatMedia = await import('../src/chat-media.js');
  const mediaStore = await import('../src/media-store.js');
  const widgetStore = await import('../src/widget-store.js');
  const { writeTar } = await import('../src/tar-lite.js');
  const { createHash } = await import('node:crypto');
  const { readdirSync } = await import('node:fs');
  const sha = (b) => createHash('sha256').update(b).digest('hex');
  const dataDir = join(dir, 'data');
  ok(CAP_MCP_GIVE === 'mcp-give' && CAP_WIDGET_FILES === 'widget-files' && PC_GIVE_LIMITS.media === chatMedia.LIMITS.file && PC_GIVE_LIMITS.artifacts === 2 * 1024 * 1024 * 1024,
    'the two worker caps are named, and a file sent to a PC has a limit (a media file: what a chat may offer; artifacts: what a worker packs)');

  // On the server: a media item of the project, the artifacts and the log of two jobs.
  const REPORT_SERVER = Buffer.concat([Buffer.from('the report kept on the server\n'), Buffer.alloc(700_000, 0x41)]);   // three pieces
  const upload = join(dir, 'upload-report.pdf');
  writeFileSync(upload, REPORT_SERVER);
  const added = mediaStore.addMediaFromPath({ path: upload, name: 'Q3 report.pdf', project: 'proj' });
  const item = added.item;
  const itemPath = mediaStore.mediaFilePath(item);
  const small = mediaStore.addMediaFromPath({ path: join(proj, 'a.txt'), name: 'a.txt', project: 'proj' }).item;
  mkdirSync(join(dataDir, 'workers', 'artifacts'), { recursive: true });
  mkdirSync(join(dataDir, 'workers', 'jobs'), { recursive: true });
  const ART = Buffer.concat([Buffer.from([0x1f, 0x8b, 8, 0]), Buffer.alloc(9000, 3)]);
  const artPath = join(dataDir, 'workers', 'artifacts', 'j1.tar.gz');
  writeFileSync(artPath, ART);
  writeFileSync(join(dataDir, 'workers', 'artifacts', 'j2.tar.gz'), Buffer.alloc(5000, 4));
  const jobView = (id, extra = {}) => ({ ok: true, job: id, worker: 'Big PC', state: 'done', running: false, exitCode: 0, logBytes: 120, log: join(dataDir, 'workers', 'jobs', `${id}.log`), tail: 'built ok\n',
    artifacts: { path: join(dataDir, 'workers', 'artifacts', `${id}.tar.gz`), bytes: 9004, count: 2, expired: false }, notes: [], error: '', ...extra });
  // What the real handlers answer (src/webapp.js, workers-jobs.js view, skills-store.js, widget-api.js): with the SERVER's paths.
  const ran = [];
  const widgetSeen = [];
  pathToolStub = async (tool, a) => {
    ran.push({ tool, args: JSON.parse(JSON.stringify(a)) });
    const view = (it) => ({ id: it.id, originalName: it.originalName, mime: it.mime, size: it.size, path: mediaStore.mediaFilePath(it), link: null, linkStatus: 'none' });
    if (tool === 'media_get') { const it = mediaStore.getMedia(a.id); return it ? { ok: true, item: view(it) } : { ok: false, error: 'Media not found in this project' }; }
    if (tool === 'media_list') return { ok: true, items: mediaStore.listMedia({ project: 'proj' }).map(view) };
    // (workers-jobs.js cancel(): the job is IN the answer, not the answer.)
    if (tool === 'worker_job' && a.action === 'cancel') return { ok: true, job: jobView(String(a.job)) };
    if (tool === 'worker_job') return a.job === 'jx' ? jobView('jx', { artifacts: { path: join(dataDir, 'workers', 'artifacts', 'jx.tar.gz'), bytes: 1, count: 1, expired: true } }) : a.job === 'j0' ? jobView('j0', { artifacts: null }) : jobView(String(a.job));
    if (tool === 'skill_get') return { ok: true, name: 'pdf', scope: 'global', path: join(dir, 'home', '.claude', 'skills', 'pdf'), files: [{ path: 'SKILL.md', size: 10 }, { path: 'scripts/run.py', size: 20 }] };
    if (tool === 'skill_list') return { ok: true, skills: [{ name: 'pdf', scope: 'global' }], scopes: [{ scope: 'global', path: join(dir, 'home', '.claude', 'skills') }, { scope: 'proj', path: join(proj, '.claude', 'skills') }] };
    if (tool === 'list_services') return { ok: true, services: [{ key: 'proj::web', name: 'web', running: false, projectPath: proj, command: 'npm start' }] };
    // A tool nobody has listed, that names places on the server in its answer and in an error.
    if (tool === 'kanban_list') return { ok: true, where: join(proj, 'src', 'app.js'), spaced: join(dataDir, 'media', 'Q3 final report.pdf'), mine: join(proj, 'docs', 'my notes.md'), text: `See ${join(proj, 'docs', 'plan.md')}. The board is kept in ${join(dataDir, 'kanban', 'proj.json')}, and ${proj}-other is another folder.`, list: [join(dataDir, 'x', 'y.bin')] };
    if (tool === 'kanban_get_task') return { ok: false, error: `Not a file: ${join(proj, 'missing.txt')} (looked in ${join(dataDir, 'media')})` };
    if (tool.startsWith('widget_')) {
      const id = String(a.id || '');
      widgetSeen.push({ tool, id, pcSource: a.pcSource || '', pcGone: !!a.pcGone, pcBy: a.pcBy || '', had: a.pcSource && existsSync(a.pcSource) ? readdirSync(a.pcSource).sort() : null });
      // As widget-api.js, on the real store: the widget is this project's, or global.
      let alias = widgetStore.resolveScope('proj', id) || 'proj';
      // The PC's folder (or its absence: the same as an empty one) is laid over the source first; then what the call carries.
      let fromPc = null;
      if ((a.pcSource || a.pcGone) && (tool === 'widget_open' || widgetStore.get(alias, id))) { fromPc = widgetStore.mergeSourceFrom(alias, id, a.pcSource || null, { by: a.pcBy }); if (!fromPc.ok) return fromPc; }
      // (Said in the answer; a file this very call gave anew is not "removed".)
      const anew = tool !== 'widget_open' ? [] : [a.html !== undefined ? 'index.html' : '', a.manifest ? 'widget.json' : '', ...Object.keys(a.fixtures && typeof a.fixtures === 'object' ? a.fixtures : {}).map((k) => `fixtures/${k}.json`)];
      const withPc = (r) => { if (fromPc) { if (a.pcSource) r.fromPc = fromPc.files; const gone = fromPc.removed.filter((f) => !anew.includes(f)); if (gone.length) r.removedWithPc = gone; } return r; };
      if (tool === 'widget_open') {
        if (a.html !== undefined || a.manifest || a.fixtures) widgetStore.writeSource(alias, id, { html: a.html, manifest: a.manifest, fixtures: a.fixtures });
        const u = widgetStore.upsert(alias, id, { title: a.title || id });
        if (!u.ok) return u;
      }
      if (tool === 'widget_render') return withPc({ ok: true, content: [{ type: 'text', text: 'rendered 1 frame' }, { type: 'image', data: 'AAAA', mimeType: 'image/png' }] });
      // (A rollback puts an earlier version's files back: the server writes them itself.)
      if (tool === 'widget_rollback') { widgetStore.writeSource(alias, id, { html: '<b>rolled back to v1</b>' }); return { ok: true, version: 1 }; }
      // A change of scope, for real (widget-store.js moveScope), answered in widget-api.js's own words: they name the server's folders.
      if (tool === 'widget_scope') {
        const to = a.global !== false ? widgetStore.GLOBAL : (widgetStore.homeAlias(alias, id) || 'proj');
        const m = widgetStore.moveScope(alias, id, to);
        if (!m.ok) return m;
        return withPc(a.global !== false
          ? { ok: true, id, scope: 'global', sourceDir: widgetStore.sourceDir(widgetStore.GLOBAL, id), leftInProject: widgetStore.sourceDir('proj', id), note: 'Now global: it shows in every project and is pinned. Its own folder was COPIED to sourceDir. The folder it came from (leftInProject) was left in place but is no longer read: edit files in sourceDir.' }
          : { ok: true, id, scope: 'project', sourceDir: widgetStore.sourceDir('proj', id), note: 'Back in its project only. Its global folder was copied over the project\'s .crundi/widgets/' + id + ' folder, so that folder is current again and is what it reads.' });
      }
      const sourceDir = widgetStore.sourceDir(alias, id);
      return withPc({ ok: true, id, title: id, state: 'open', sourceDir, sources: a.withSqlite ? { rows: { kind: 'sqlite', rev: 1 }, data: { kind: 'push', rev: 1 } } : { data: { kind: 'push', rev: 1 } },
        // (As widget-api.js: one line when there is no index.html yet, the other when there is.)
        next: [existsSync(join(sourceDir, 'index.html')) ? 'Edit the files in sourceDir; the widget reloads on save. Call widget_render to see it before you say it is done.' : `Write ${join(sourceDir, 'index.html')} (a body fragment: markup, <style>, <script>). It hot-reloads on save.`] });
    }
    return null;
  };
  const ranOf = (tool) => ran.filter(r => r.tool === tool);

  // A PC that takes what it is given: its own disk (path -> bytes), and the folders it has.
  const pcRoot = '/pc/work';
  const pcDisk = new Map();
  const pcFolders = new Map();    // path as the chat names it -> { tar: Buffer, name } | { error }
  const FULL = ['info', 'terminal', 'pause', 'jobs', 'chats', 'source-errors', 'mcp-files', 'mcp-give', 'widget-files'];
  function givePc(key, { caps = FULL, chats = [], mem = new Map(), behave = {}, folders = pcFolders } = {}) {
    const w = fakeWorker(key, { caps, chats });
    w.mem = mem; w.behave = behave; w.parts = 0; w.needs = [];
    const say = (m) => { try { w.send(m); } catch { /* link gone */ } };
    w.ws.on('message', (raw) => {
      const m = JSON.parse(raw.toString());
      // (A link that dropped hears nothing more.)
      if (w.dead) return;
      if (m.type === 'mcp.give') {
        if (w.behave.refuse) return say({ type: 'mcp.take', req: m.req, id: m.id, error: w.behave.refuse, detail: w.behave.detail });
        const k = `${m.req}:${m.id}`;
        let st = mem.get(k);
        // A file that slot already holds, whole (it was brought before): said at once, nothing is sent.
        const there = `${pcRoot}/.crundi-chats/${m.chat}.files/${m.slot}/${m.name}`;
        if (!st && pcDisk.has(there) && pcDisk.get(there).length === m.size) { w.hadIt = (w.hadIt || 0) + 1; return say({ type: 'mcp.kept', req: m.req, id: m.id, path: there }); }
        if (!st || st.slot !== m.slot) { st = { chat: m.chat, slot: m.slot, name: m.name, size: m.size, chunks: [], received: 0, done: '' }; mem.set(k, st); }
        return say(st.done ? { type: 'mcp.kept', req: m.req, id: m.id, path: st.done } : { type: 'mcp.take', req: m.req, id: m.id, from: st.received });
      }
      if (m.type === 'mcp.part') {
        const st = mem.get(`${m.req}:${m.id}`);
        if (!st || st.done) return;
        if (m.off !== st.received) { if (m.off > st.received) say({ type: 'mcp.take', req: m.req, id: m.id, from: st.received }); return; }
        const data = Buffer.from(m.b64, 'base64');
        st.chunks.push(data); st.received += data.length; w.parts++;
        if (w.behave.dropAfter && w.parts === w.behave.dropAfter) { w.dead = true; w.ws.terminate(); return; }
        // What it has written so far (the server sends no further ahead of this than its window).
        if (!m.last) { if (!w.behave.silent) say({ type: 'mcp.got', req: m.req, id: m.id, received: st.received }); return; }
        if (st.received !== st.size) return say({ type: 'mcp.kept', req: m.req, id: m.id, error: 'incomplete', detail: `${st.received} of ${st.size} bytes` });
        st.done = `${pcRoot}/.crundi-chats/${st.chat}.files/${st.slot}/${st.name}`;
        pcDisk.set(st.done, Buffer.concat(st.chunks));
        return say({ type: 'mcp.kept', req: m.req, id: m.id, path: st.done });
      }
      if (m.type === 'mcp.need') {
        w.needs.push(m);
        const f = folders.get(m.path);
        if (!f) return say({ type: 'mcp.file', req: m.req, id: m.id, error: 'missing', resolved: `${pcRoot}/proj@x/${m.path}` });
        if (f.error) return say({ type: 'mcp.file', req: m.req, id: m.id, error: f.error, size: f.size, folder: true, name: f.name, resolved: m.path });
        if (!m.folder) return say({ type: 'mcp.file', req: m.req, id: m.id, error: 'folder', resolved: m.path });
        return say({ type: 'mcp.file', req: m.req, id: m.id, off: 0, b64: f.tar.toString('base64'), last: true, size: f.tar.length, name: f.name, resolved: m.path, folder: true });
      }
    });
    return w;
  }
  /** A folder as the PC has it, as the tar the worker would send. */
  const tarOf = async (files) => {
    const root = mkdtempSync(join(dir, 'pc-folder-'));
    for (const [rel, text] of Object.entries(files)) { mkdirSync(join(root, rel, '..'), { recursive: true }); writeFileSync(join(root, rel), text); }
    const parts = [];
    await writeTar(root, Object.keys(files), (b) => { parts.push(Buffer.from(b)); });
    return Buffer.concat(parts);
  };
  const noServerPath = (v) => { const t = JSON.stringify(v); return !t.includes(dataDir) && !t.includes(proj) && !t.includes(join(dir, 'home')); };

  const kg = joinPc('Give PC', 'dev-give');
  let pc = givePc(kg.key);
  await pc.ready; await until(() => pc.of('welcome')[0]);
  const G = (await ui.create('proj', { where: `worker:${kg.id}`, sessionMode: 'new' })).id;
  await until(() => pc.of('chat.spawn', G)[0]);
  pc.send({ type: 'chat.started', chat: G, pid: 601 });
  await until(() => svc.chats.view(G)?.state === 'running');
  let reqG = 0;
  const callG = async (w, tool, args, { chat = G, req = `g${++reqG}`, ms = 15000 } = {}) => {
    w.send({ type: 'mcp.call', chat, req, tool, args });
    const r = await until(() => w.of('mcp.result').find(m => m.req === req), ms);
    return { req, result: r ? r.result : null };
  };
  const slotsOfG = () => { try { return readdirSync(join(dataDir, 'chat-media', G, 'pc')); } catch { return []; } };
  const seenG = [];
  ui.on(G, (e) => {
    if (e.type === 'entry' && e.entry.kind === 'notice') seenG.push({ id: e.entry.id, text: e.entry.text });
    if (e.type === 'patch') seenG.push({ id: e.id, ...e.patch });
  });

  // ── media_get: the file is on the PC, and the answer names it there ──
  {
    const { result: r } = await callG(pc, 'media_get', { id: item.id });
    const where = r && r.item && r.item.path;
    const offer = pc.of('mcp.give')[0];
    ok(r && r.ok && typeof where === 'string' && where.startsWith(`${pcRoot}/.crundi-chats/${G}.files/`) && where.endsWith('/Q3 report.pdf') && r.item.onPc === 'Give PC',
      'media_get in a chat on a PC: the answer names the file where it is on that PC', JSON.stringify(r));
    ok(pcDisk.has(where) && sha(pcDisk.get(where)) === sha(REPORT_SERVER), 'and the bytes there are the server\'s file');
    ok(noServerPath(r) && where !== itemPath, 'no path on the server is in the answer');
    // The decoy: nothing is made on the SERVER at the place the PC named (the server only passes the name on).
    ok(!existsSync(where) && !existsSync(pcRoot), 'the server made nothing at that path on its own disk');
    ok(offer && offer.chat === G && offer.size === REPORT_SERVER.length && offer.name === 'Q3 report.pdf' && /^[0-9a-f]{16}$/.test(offer.slot) && pc.parts === 3,
      'the PC was offered the file with its size before a byte was sent, then got it in pieces', JSON.stringify(offer && { ...offer, parts: pc.parts }));
    const line = seenG.filter(e => /^Sending Q3 report\.pdf to Give PC: /.test(e.text || ''));
    ok(line.length >= 2 && / of 684 KB$/.test(line[0].text) && seenG.some(e => e.id === line[0].id && e.kind === 'gone'), 'a big one says in the chat how far it is, and the line goes when it is there', JSON.stringify(seenG.slice(0, 6)));
    // Asked for again: the same copy, nothing sent twice.
    const before = pc.of('mcp.give').length;
    const { result: r2 } = await callG(pc, 'media_get', { id: item.id });
    ok(r2 && r2.ok && r2.item.path === where && pc.parts === 3 && ranOf('media_get').length === 2, 'asked for again, the answer names the same copy and nothing is sent a second time', JSON.stringify(r2));
    // ...but not on the server's own word: the PC was offered the slot it went to, and said it still has the file there.
    const again = pc.of('mcp.give').slice(before);
    ok(again.length === 1 && again[0].slot === offer.slot && again[0].size === REPORT_SERVER.length && pc.hadIt === 1, 'the PC is asked each time: the same slot is offered, and it answers that the file is there', JSON.stringify(again));
    // The file is removed on the PC (by hand, or with the chat's folder): the next answer does not name a file that is not there.
    pcDisk.delete(where);
    const { result: r3 } = await callG(pc, 'media_get', { id: item.id });
    ok(r3 && r3.ok && r3.item.path === where && pc.parts === 6 && pcDisk.has(where) && sha(pcDisk.get(where)) === sha(REPORT_SERVER), 'removed on the PC, it is sent again: the path the answer names is a file that is there', JSON.stringify({ r3, parts: pc.parts }));
    pc.parts = 3;
  }

  // ── The PC's disk sets the pace: no further ahead of what it wrote than the window ──
  {
    const WINDOW = 4 * 1024 * 1024;
    const bigFile = join(dir, 'upload-big.bin');
    writeFileSync(bigFile, Buffer.alloc(7 * 1024 * 1024, 0x42));
    const bigItem = mediaStore.addMediaFromPath({ path: bigFile, name: 'big.bin', project: 'proj' }).item;
    // A PC that takes the pieces and does not say it wrote them (a disk that has stalled).
    pc.behave.silent = true;
    const partsBefore = pc.of('mcp.part').length;
    const req = 'pace1';
    pc.send({ type: 'mcp.call', chat: G, req, tool: 'media_get', args: { id: bigItem.id } });
    await until(() => pc.of('mcp.part').filter(m => m.req === req).length >= WINDOW / 262144);
    await sleep(400);
    const sentSilent = pc.of('mcp.part').filter(m => m.req === req);
    ok(sentSilent.length === WINDOW / 262144 && !pc.of('mcp.result').some(m => m.req === req), `a PC that does not say what it wrote is sent ${WINDOW / 1048576} MB and no more`, String(sentSilent.length));
    // It writes again: the rest follows.
    pc.behave.silent = false;
    const st = pc.mem.get(`${req}:0`);
    pc.send({ type: 'mcp.got', req, id: 0, received: st.received });
    const done = await until(() => pc.of('mcp.result').find(m => m.req === req), 15000);
    ok(done && done.result.ok && pcDisk.get(done.result.item.path).length === 7 * 1024 * 1024 && pc.of('mcp.part').length - partsBefore === 28, 'once it says so, the rest follows and the file is whole', JSON.stringify(done && done.result).slice(0, 200));
    pc.parts = 3;
  }

  // ── media_list: no copies, no paths ──
  {
    const before = pc.of('mcp.give').length;
    const { result: r } = await callG(pc, 'media_list', {});
    ok(r && r.ok && r.items.length >= 2 && r.items.every(i => !('path' in i) && i.id && i.originalName) && /media_get/.test(r.note || '') && /Give PC/.test(r.note), 'media_list in a chat on a PC lists the items without a path, and says media_get brings one', JSON.stringify(r).slice(0, 400));
    ok(pc.of('mcp.give').length === before && noServerPath(r), 'nothing is copied for a list, and no server path is in it');
  }

  // ── Over the limit: nothing is sent ──
  {
    pcGiveOverrides.media = 1000;
    const before = pc.of('mcp.give').length;
    const { result: r } = await callG(pc, 'media_get', { id: small.id });
    const { result: big2 } = await callG(pc, 'media_get', { id: item.id });   // (brought before: still the copy it has)
    delete pcGiveOverrides.media;
    ok(small.size <= 1000 && r && r.ok && r.item.path.startsWith(pcRoot), 'under the limit it goes', JSON.stringify(r));
    // A file over it that the PC does not have yet.
    const huge = mediaStore.addMediaFromPath({ path: upload, name: 'second copy.pdf', project: 'proj' }).item;
    pcGiveOverrides.media = 1000;
    const b2 = pc.of('mcp.give').length;
    const { result: no } = await callG(pc, 'media_get', { id: huge.id });
    delete pcGiveOverrides.media;
    ok(no && no.ok === false && /second copy\.pdf is 0\.7 MB; a file brought to a PC can be at most 0\.0 MB\. Nothing was sent\./.test(no.error) && pc.of('mcp.give').length === b2 && noServerPath(no) && Object.keys(no).join() === 'ok,error',
      'over the limit: a plain error, checked on the server, and not a byte (nor an offer) is sent', JSON.stringify(no));
    ok(big2 && big2.ok && pc.of('mcp.give').length >= before, 'what the PC already has is still named');
  }

  // ── The PC cannot take it ──
  {
    const again = mediaStore.addMediaFromPath({ path: upload, name: 'third.pdf', project: 'proj' }).item;
    pc.behave.refuse = 'no-room'; pc.behave.detail = '1000000 bytes are needed, 5 are free';
    const { result: no } = await callG(pc, 'media_get', { id: again.id });
    pc.behave.refuse = '';
    ok(no && no.ok === false && /Give PC has not enough room for third\.pdf \(0\.7 MB\): 1000000 bytes are needed, 5 are free/.test(no.error) && noServerPath(no) && pc.parts === 3 + 1, 'a PC without the room says so before anything is sent, and the chat is told in plain words', JSON.stringify(no));
  }

  // ── A job's artifacts and its log ──
  {
    const { result: r } = await callG(pc, 'worker_job', { job: 'j1' });
    const where = r && r.artifacts && r.artifacts.path;
    ok(r && r.ok && r.state === 'done' && r.tail === 'built ok\n' && typeof where === 'string' && where.startsWith(`${pcRoot}/.crundi-chats/${G}.files/`) && where.endsWith('/j1.tar.gz') && r.artifacts.onPc === 'Give PC' && r.artifacts.count === 2,
      'worker_job in a chat on a PC: the artifacts are on that PC and the answer names them there', JSON.stringify(r));
    ok(pcDisk.has(where) && sha(pcDisk.get(where)) === sha(ART) && !('log' in r) && /action "log"/.test(r.logNote || '') && noServerPath(r), 'the bytes are the server\'s; the log (a file on the server) is not named, its text is what the chat reads');
    pcGiveOverrides.artifacts = 100;
    const { result: over } = await callG(pc, 'worker_job', { job: 'j2' });
    delete pcGiveOverrides.artifacts;
    ok(over && over.ok && over.state === 'done' && !('path' in over.artifacts) && /at most/.test(over.artifacts.notBrought || '') && over.artifacts.count === 2 && noServerPath(over),
      'artifacts over the limit: the job\'s state still stands, the files are not brought, and it says why (no path)', JSON.stringify(over));
    // Cancelled: the answer holds the job in `job`. The same there: the artifacts on the PC, no log, nothing of the server's.
    const leaksBefore = svcLog.filter(l => /named a place in the server's data folder/.test(l)).length;
    const { result: can } = await callG(pc, 'worker_job', { job: 'j1', action: 'cancel' });
    ok(can && can.ok && can.job && can.job.state === 'done' && can.job.artifacts.path === where && can.job.artifacts.onPc === 'Give PC' && !('log' in can.job) && /action "log"/.test(can.job.logNote || '') && noServerPath(can) && !JSON.stringify(can).includes('(a file on the server)'),
      'worker_job cancel (the job is inside the answer): its artifacts are named on the PC, its log is left out, and nothing is put in their place', JSON.stringify(can));
    ok(svcLog.filter(l => /named a place in the server's data folder/.test(l)).length === leaksBefore, '...and nothing is logged as a place of the server\'s that got out');
    const { result: exp } = await callG(pc, 'worker_job', { job: 'jx' });
    const { result: none } = await callG(pc, 'worker_job', { job: 'j0' });
    ok(exp && exp.ok && exp.artifacts.expired === true && !('path' in exp.artifacts) && none && none.ok && none.artifacts === null && noServerPath(exp) && noServerPath(none), 'artifacts that are gone, or a job with none: nothing is sent and no path is named');
  }

  // ── Places on the server that are of no use on a PC ──
  {
    const { result: sg } = await callG(pc, 'skill_get', { name: 'pdf' });
    const { result: sl } = await callG(pc, 'skill_list', {});
    const { result: ls } = await callG(pc, 'list_services', {});
    ok(sg && sg.ok && !('path' in sg) && sg.files.map(f => f.path).join() === 'SKILL.md,scripts/run.py' && /skill_get/.test(sg.note || '') && noServerPath(sg), 'skill_get: the skill\'s folder on the server is not named; its files (relative) still are', JSON.stringify(sg));
    ok(sl && sl.ok && sl.scopes.every(x => !('path' in x) && x.scope) && noServerPath(sl), 'skill_list: no folder of the server\'s', JSON.stringify(sl));
    ok(ls && ls.ok && ls.services[0].key === 'proj::web' && !('projectPath' in ls.services[0]) && noServerPath(ls), 'list_services: the service is listed, where it is kept on the server is not', JSON.stringify(ls));
    // Any other tool: a path in the chat's project is named as the chat has it; one in the server's data is taken out.
    const { result: any } = await callG(pc, 'kanban_list', {});
    ok(any && any.where === 'src/app.js' && any.spaced === '(a file on the server)' && any.mine === 'docs/my notes.md' && /^See docs\/plan\.md\. The board is kept in \(a file on the server\), and /.test(any.text) && any.text.endsWith(`, and ${proj}-other is another folder.`) && any.list[0] === '(a file on the server)',
      'any other tool: a path in the project is named as the chat has it (relative to its folder), one in the server\'s data folder is taken out', JSON.stringify(any));
    const { result: err } = await callG(pc, 'kanban_get_task', {});
    ok(err && err.ok === false && err.error === 'Not a file: missing.txt (looked in (a file on the server))' && noServerPath(err), 'an error that names such places is put the same way', JSON.stringify(err));
  }

  // ── A link that drops while a file is on its way to the PC ──
  {
    const fourth = mediaStore.addMediaFromPath({ path: upload, name: 'dropped.pdf', project: 'proj' }).item;
    const mem = pc.mem;
    pc.parts = 0; pc.behave.dropAfter = 1;
    const req = 'drop1';
    const ranBefore = ranOf('media_get').length;
    pc.send({ type: 'mcp.call', chat: G, req, tool: 'media_get', args: { id: fourth.id } });
    await until(() => pc.closed);
    const half = mem.get(`${req}:0`);
    ok(half && half.received === 262144 && !half.done, 'the link drops after the first piece');
    // Back: the worker lists its chat, and sends the call it has no answer to again (the same req).
    const pc2 = givePc(kg.key, { chats: [{ chat: G, running: true, outBytes: 0 }], mem });
    await pc2.ready; await until(() => pc2.of('welcome')[0]);
    pc2.send({ type: 'chat.attach', chat: G, from: 0 });
    pc2.send({ type: 'mcp.call', chat: G, req, tool: 'media_get', args: { id: fourth.id } });
    const done = await until(() => pc2.of('mcp.result').find(m => m.req === req), 15000);
    const again = pc2.of('mcp.give').find(m => m.req === req);
    ok(done && done.result.ok && pcDisk.has(done.result.item.path) && sha(pcDisk.get(done.result.item.path)) === sha(REPORT_SERVER), 'the file is whole on the PC after the link came back', JSON.stringify(done && done.result).slice(0, 300));
    ok(again && again.slot === half.slot && pc2.of('mcp.part').filter(m => m.req === req)[0].off === 262144 && pc2.parts === 2, 'it was offered again and carried on from the byte the PC had: a drop costs one piece, not the file', JSON.stringify({ off: (pc2.of('mcp.part')[0] || {}).off, parts: pc2.parts }));
    ok(ranOf('media_get').length === ranBefore + 1, 'the tool ran once, not again for the call sent a second time');
    pc = pc2;
  }

  // ── Widgets: the PC's folder is what the chat edits ──
  {
    const wdir = widgetStore.sourceDir('proj', 'build-status');
    ok(wdir === join(proj, '.crundi', 'widgets', 'build-status'), 'on the server a project widget\'s files are in the project\'s .crundi/widgets/<id>');
    // Opened with what the call carries; the PC has no folder for it yet.
    const { result: o } = await callG(pc, 'widget_open', { id: 'build-status', html: '<b>from the call</b>', manifest: { title: 'Build' }, pcSource: '/etc' });
    const asked = pc.needs.at(-1);
    ok(o && o.ok && o.sourceDir === '.crundi/widgets/build-status' && noServerPath(o),
      'widget_open in a chat on a PC names the widget\'s folder as the chat has it, in its own project folder', JSON.stringify(o));
    // What to do next, as it is on a PC: no "edit the files in sourceDir; the widget reloads on save".
    ok(o.next.length === 1 && o.next[0] === 'Write the widget\'s files in .crundi/widgets/build-status/ on this PC: they are used at the next widget_open, widget_get or widget_render (nothing reloads on save here). Call widget_render to see it before you say it is done.',
      'its "next" says what is true on a PC: where to write the files, and when they are used', JSON.stringify(o.next));
    const { result: o0 } = await callG(pc, 'widget_open', { id: 'no-html-yet' });
    ok(o0 && o0.ok && o0.next[0] === 'Write .crundi/widgets/no-html-yet/index.html (a body fragment: markup, <style>, <script>). On this PC; it is used at the next widget_open, widget_get or widget_render.' && noServerPath(o0),
      '...and for a widget with no markup yet: write it on this PC, used at the next widget call (nothing "hot-reloads")', JSON.stringify(o0.next));
    ok(asked && asked.path === '.crundi/widgets/build-status' && asked.folder === true && asked.chat === G && Array.isArray(o.onPc) && /there is no \.crundi\/widgets\/build-status on this PC yet/.test(o.onPc[0]),
      'the PC was asked for that folder first; it has none, and the answer says so and what the widget is made of meanwhile', JSON.stringify({ asked, onPc: o.onPc }));
    ok(widgetSeen.at(-1).pcSource === '', 'a chat cannot say where the "PC\'s folder" is: that is the server\'s to fetch');
    ok(readFileSync(join(wdir, 'index.html'), 'utf8') === '<b>from the call</b>', '(the server now has what the call carried)');

    // The chat writes its own files on the PC. The server's copy at the same place is the decoy.
    pcFolders.set('.crundi/widgets/build-status', { name: 'build-status', tar: await tarOf({ 'index.html': '<b>made on the PC</b>', 'fixtures/empty.json': '{}' }) });
    const { result: rr } = await callG(pc, 'widget_render', { id: 'build-status' });
    const seen = widgetSeen.at(-1);
    ok(rr && rr.ok && rr.content[1].type === 'image' && /the widget's files are the ones in \.crundi\/widgets\/build-status on this PC/.test(rr.content.at(-1).text) && noServerPath(rr),
      'widget_render: the picture comes back, and the answer says whose files were drawn', JSON.stringify(rr).slice(0, 500));
    ok(readFileSync(join(wdir, 'index.html'), 'utf8') === '<b>made on the PC</b>' && readFileSync(join(wdir, 'fixtures', 'empty.json'), 'utf8') === '{}',
      'what was drawn is the PC\'s file: the server\'s own copy at that place was not the one used');
    ok(JSON.parse(readFileSync(join(wdir, 'widget.json'), 'utf8')).title === 'Build', 'what only the server has (the manifest an earlier call carried) is left as it is');
    ok(seen.pcSource.startsWith(join(dataDir, 'chat-media', G, 'pc')) && seen.had.join() === 'fixtures,index.html' && !existsSync(seen.pcSource), 'the tool was given the copy the server fetched, and the copy is gone afterwards', JSON.stringify(seen));
    const { result: g1 } = await callG(pc, 'widget_get', { id: 'build-status', withSqlite: true });
    ok(g1 && g1.ok && g1.fromPc === 2 && g1.sourceDir === '.crundi/widgets/build-status' && g1.onPc.some(t => /file, sqlite or command reads the SERVER's project folder/.test(t)) && noServerPath(g1),
      'a source that reads a file or a database: the answer says it reads the server\'s project folder, not this PC\'s', JSON.stringify(g1.onPc));
    // What a call carries for a file the PC's folder holds: refused, nothing changed, and said where to edit it.
    // (It was applied on the server and then replaced by the PC's older file at the next widget call, with no word of it.)
    {
      const ws = widgetSeen.length;
      const { result: no } = await callG(pc, 'widget_open', { id: 'build-status', html: '<b>inline v3</b>' });
      ok(no && no.ok === false && /^widget_open was not run, and nothing was changed: it gave html, but \.crundi\/widgets\/build-status\/index\.html is on Give PC, and the files in that folder are what this widget is built from in this chat/.test(no.error) && /Edit that file on this PC and call widget_open without it, or remove it there first\.$/.test(no.error),
        'widget_open with html while the PC\'s folder holds index.html: refused, and it says to edit the file on the PC', JSON.stringify(no));
      ok(widgetSeen.length === ws && readFileSync(join(wdir, 'index.html'), 'utf8') === '<b>made on the PC</b>' && slotsOfG().length === 0 && noServerPath(no), '...the tool was not run, the widget is as it was, and the copy fetched for the check is gone');
      const { result: no2 } = await callG(pc, 'widget_open', { id: 'build-status', fixtures: { empty: { a: 1 }, other: {} }, manifest: { title: 'B2' } });
      ok(no2 && no2.ok === false && /it gave fixtures\.empty, but \.crundi\/widgets\/build-status\/fixtures\/empty\.json is on Give PC/.test(no2.error) && widgetSeen.length === ws, 'the same for a fixture the folder holds (the manifest and the other fixture, which it does not hold, are not what is refused)', JSON.stringify(no2));
      // What the folder does NOT hold is taken from the call as before.
      const { result: yes } = await callG(pc, 'widget_open', { id: 'build-status', manifest: { title: 'Build 2' } });
      ok(yes && yes.ok && JSON.parse(readFileSync(join(wdir, 'widget.json'), 'utf8')).title === 'Build 2' && readFileSync(join(wdir, 'index.html'), 'utf8') === '<b>made on the PC</b>', 'a manifest in the call, while the PC\'s folder has none: applied', JSON.stringify(yes).slice(0, 200));
    }
    // A file the chat removes from its folder on the PC goes from the widget too; what the server made itself stays.
    {
      pcFolders.set('.crundi/widgets/build-status', { name: 'build-status', tar: await tarOf({ 'index.html': '<b>made on the PC</b>', 'fixtures/empty.json': '{}', 'extra.css': 'b{color:red}', 'img/logo.svg': '<svg/>' }) });
      const { result: a1 } = await callG(pc, 'widget_get', { id: 'build-status' });
      ok(a1 && a1.ok && a1.fromPc === 4 && !('removedWithPc' in a1) && existsSync(join(wdir, 'extra.css')) && existsSync(join(wdir, 'img', 'logo.svg')), 'files added on the PC are in the widget at the next widget call');
      pcFolders.set('.crundi/widgets/build-status', { name: 'build-status', tar: await tarOf({ 'index.html': '<b>made on the PC</b>' }) });
      const { result: a2 } = await callG(pc, 'widget_get', { id: 'build-status' });
      ok(a2 && a2.ok && a2.fromPc === 1 && !existsSync(join(wdir, 'extra.css')) && !existsSync(join(wdir, 'img')) && !existsSync(join(wdir, 'fixtures', 'empty.json')) && existsSync(join(wdir, 'index.html')),
        'files removed from the folder on the PC are removed from the widget on the server (and a folder that leaves empty)', JSON.stringify(a2));
      ok(JSON.stringify([...a2.removedWithPc].sort()) === '["extra.css","fixtures/empty.json","img/logo.svg"]' && a2.onPc.some(t => /^Removed from the widget, because they are no longer in \.crundi\/widgets\/build-status on this PC: /.test(t)) && JSON.parse(readFileSync(join(wdir, 'widget.json'), 'utf8')).title === 'Build 2',
        '...the answer says which, and what the server made itself (the manifest a call carried) is not touched', JSON.stringify(a2.onPc));
      const { result: a3 } = await callG(pc, 'widget_get', { id: 'build-status' });
      ok(a3 && a3.ok && !('removedWithPc' in a3), 'nothing is removed twice');
    }
    // The whole folder removed on the PC is the same as an emptied one: what this chat brought goes from the widget, and it is said.
    {
      const dirOf = (id) => widgetStore.sourceDir('proj', id);
      pcFolders.set('.crundi/widgets/gone-folder', { name: 'gone-folder', tar: await tarOf({ 'index.html': '<b>PC v1</b>', 'a.css': 'b{}' }) });
      const { result: g0 } = await callG(pc, 'widget_open', { id: 'gone-folder', manifest: { title: 'G' } });
      ok(g0 && g0.ok && g0.fromPc === 2 && readFileSync(join(dirOf('gone-folder'), 'index.html'), 'utf8') === '<b>PC v1</b>' && widgetSeen.at(-1).pcBy === G, 'a widget built from the PC\'s folder (the tool is told which chat brought it)', JSON.stringify(g0).slice(0, 200));
      pcFolders.delete('.crundi/widgets/gone-folder');
      const { result: g1 } = await callG(pc, 'widget_get', { id: 'gone-folder' });
      ok(g1 && g1.ok && widgetSeen.at(-1).pcGone === true && widgetSeen.at(-1).pcSource === '' && !existsSync(join(dirOf('gone-folder'), 'index.html')) && !existsSync(join(dirOf('gone-folder'), 'a.css')) && existsSync(join(dirOf('gone-folder'), 'widget.json')),
        'the whole folder removed on the PC: what the PC brought is removed from the widget, as when the folder is emptied (what the server made stays)', JSON.stringify(g1).slice(0, 300));
      ok(JSON.stringify([...(g1.removedWithPc || [])].sort()) === '["a.css","index.html"]' && !('fromPc' in g1) && g1.onPc.some(t => /there is no \.crundi\/widgets\/gone-folder on this PC any more, so the widget is what its calls carried/.test(t)) && g1.onPc.some(t => /^Removed from the widget, because they are no longer in \.crundi\/widgets\/gone-folder on this PC: /.test(t)),
        '...and the answer says so: no folder on this PC any more, and which files went', JSON.stringify(g1.onPc));
      const { result: g2 } = await callG(pc, 'widget_get', { id: 'gone-folder' });
      ok(g2 && g2.ok && !('removedWithPc' in g2) && /on this PC yet/.test(g2.onPc[0]), 'nothing more is removed after that');

      // A file is removed only while the server's copy is still the one the PC brought. Three ways it is not:
      // (a) the folder was removed on the PC, then html was given in a call, then other files written on the PC.
      pcFolders.set('.crundi/widgets/seq-a', { name: 'seq-a', tar: await tarOf({ 'index.html': '<b>PC first</b>' }) });
      await callG(pc, 'widget_open', { id: 'seq-a' });
      await callG(pc, 'widget_get', { id: 'seq-a' });
      pcFolders.delete('.crundi/widgets/seq-a');
      const { result: sa1 } = await callG(pc, 'widget_open', { id: 'seq-a', html: '<b>given in the call</b>' });
      pcFolders.set('.crundi/widgets/seq-a', { name: 'seq-a', tar: await tarOf({ 'style.css': 'b{}' }) });
      const { result: sa2 } = await callG(pc, 'widget_get', { id: 'seq-a' });
      ok(sa1 && sa1.ok && !('removedWithPc' in sa1) && sa2 && sa2.ok && readFileSync(join(dirOf('seq-a'), 'index.html'), 'utf8') === '<b>given in the call</b>' && existsSync(join(dirOf('seq-a'), 'style.css')) && !('removedWithPc' in sa2),
        '(a) folder removed on the PC, html given in a call, then only style.css written on the PC: the html the call gave stays', JSON.stringify({ sa1: sa1 && sa1.removedWithPc, sa2: sa2 && sa2.removedWithPc, has: existsSync(join(dirOf('seq-a'), 'index.html')) }));
      // (b) a rollback, then index.html removed on the PC as the rollback's note says.
      pcFolders.set('.crundi/widgets/seq-b', { name: 'seq-b', tar: await tarOf({ 'index.html': '<b>PC v2</b>', 'notes.txt': 'n' }) });
      await callG(pc, 'widget_open', { id: 'seq-b' });
      const { result: sb1 } = await callG(pc, 'widget_rollback', { id: 'seq-b', version: 1 });
      pcFolders.set('.crundi/widgets/seq-b', { name: 'seq-b', tar: await tarOf({ 'notes.txt': 'n' }) });
      const { result: sb2 } = await callG(pc, 'widget_get', { id: 'seq-b' });
      ok(sb1 && sb1.ok && sb2 && sb2.ok && readFileSync(join(dirOf('seq-b'), 'index.html'), 'utf8') === '<b>rolled back to v1</b>' && !('removedWithPc' in sb2),
        '(b) a rollback, then index.html removed on the PC as its note says: the rolled-back file stays', JSON.stringify(sb2).slice(0, 300));
      // ...and the same when the whole folder is removed instead.
      pcFolders.delete('.crundi/widgets/seq-b');
      const { result: sb3 } = await callG(pc, 'widget_get', { id: 'seq-b' });
      ok(sb3 && sb3.ok && readFileSync(join(dirOf('seq-b'), 'index.html'), 'utf8') === '<b>rolled back to v1</b>' && JSON.stringify(sb3.removedWithPc) === '["notes.txt"]', '...also when the whole folder is then removed there (only what is still the PC\'s copy goes)', JSON.stringify(sb3.removedWithPc));
      // (c) made global, html given while global, put back in the project, then index.html removed on the PC as the note says.
      pcFolders.set('.crundi/widgets/seq-c', { name: 'seq-c', tar: await tarOf({ 'index.html': '<b>PC old</b>', 'x.txt': 'x' }) });
      await callG(pc, 'widget_open', { id: 'seq-c' });
      const { result: sc1 } = await callG(pc, 'widget_scope', { id: 'seq-c', global: true });
      const { result: sc2 } = await callG(pc, 'widget_open', { id: 'seq-c', html: '<b>newer, given while global</b>' });
      const { result: sc3 } = await callG(pc, 'widget_scope', { id: 'seq-c', global: false });
      ok(sc1 && sc1.ok && sc2 && sc2.ok && sc3 && sc3.ok && sc3.scope === 'project' && readFileSync(join(dirOf('seq-c'), 'index.html'), 'utf8') === '<b>newer, given while global</b>', '(the widget went global, was given new html there, and came back: the project\'s folder has the newer html)', JSON.stringify([sc1 && sc1.ok, sc2 && (sc2.ok || sc2.error), sc3 && (sc3.ok || sc3.error)]));
      pcFolders.set('.crundi/widgets/seq-c', { name: 'seq-c', tar: await tarOf({ 'x.txt': 'x' }) });
      const { result: sc4 } = await callG(pc, 'widget_get', { id: 'seq-c' });
      ok(sc4 && sc4.ok && readFileSync(join(dirOf('seq-c'), 'index.html'), 'utf8') === '<b>newer, given while global</b>' && !('removedWithPc' in sc4),
        '(c) then index.html removed on the PC as the note says: the newer html stays', JSON.stringify(sc4).slice(0, 300));

      // Another chat, on another PC that has no such folder, only looks: nothing of what THIS chat brought is removed.
      pcFolders.set('.crundi/widgets/shared-one', { name: 'shared-one', tar: await tarOf({ 'index.html': '<b>built by the first chat</b>', 'app.js': '1' }) });
      await callG(pc, 'widget_open', { id: 'shared-one' });
      const k2 = joinPc('Second PC', 'dev-second');
      const pcB = givePc(k2.key, { folders: new Map() });
      await pcB.ready; await until(() => pcB.of('welcome')[0]);
      const H = (await ui.create('proj', { where: `worker:${k2.id}`, sessionMode: 'new' })).id;
      await until(() => pcB.of('chat.spawn', H)[0]);
      pcB.send({ type: 'chat.started', chat: H, pid: 603 });
      await until(() => svc.chats.view(H)?.state === 'running');
      const { result: other } = await callG(pcB, 'widget_get', { id: 'shared-one' }, { chat: H });
      ok(other && other.ok && widgetSeen.at(-1).pcGone === true && widgetSeen.at(-1).pcBy === H && !('removedWithPc' in other) && readFileSync(join(dirOf('shared-one'), 'index.html'), 'utf8') === '<b>built by the first chat</b>' && existsSync(join(dirOf('shared-one'), 'app.js')),
        'another chat whose PC has no such folder reads the widget: nothing the first chat brought is removed', JSON.stringify(other).slice(0, 300));
      ui.close(H);
      try { pcB.ws.close(); } catch { /* gone */ }
    }
    // Tools that read nothing of the folder do not fetch it.
    const nb = pc.needs.length;
    const { result: sd } = await callG(pc, 'widget_set_data', { id: 'build-status', value: 1 });
    const { result: rb } = await callG(pc, 'widget_rollback', { id: 'build-status', version: 1 });
    ok(sd && sd.ok && pc.needs.length === nb && rb && rb.ok && /Rolled back on the server\. If \.crundi\/widgets\/build-status on this PC still holds the newer files/.test((rb.onPc || []).join(' ')),
      'pushed data needs no folder; a rollback says the PC\'s own files are not rolled back', JSON.stringify(rb));
    // A folder too large for a widget: the tool is not run on the server's copy in its place.
    pcFolders.set('.crundi/widgets/too-big', { error: 'too-large', size: 30 * 1048576, name: 'too-big' });
    const wb = widgetSeen.length;
    const { result: tb } = await callG(pc, 'widget_get', { id: 'too-big' });
    ok(tb && tb.ok === false && /widget_get was not run: the widget's folder on Give PC could not be brought to the server\. .*30 MB; a widget's folder can be at most 20 MB/.test(tb.error) && widgetSeen.length === wb && noServerPath(tb),
      'a folder on the PC that cannot be brought: the tool is not run (never on the server\'s copy instead), and says why', JSON.stringify(tb));
    // A global widget: its files are in the server's own data, in no project folder. Nothing on the PC is read for
    // it or laid over it, ONE note says so, and leaving its folder out is by design, not a leak to log.
    {
      ok(widgetStore.upsert(widgetStore.GLOBAL, 'everywhere', { title: 'Everywhere', slot: 'cell' }).ok && widgetStore.resolveScope('proj', 'everywhere') === widgetStore.GLOBAL, '(a global widget is on record)');
      pcFolders.set('.crundi/widgets/everywhere', { name: 'everywhere', tar: await tarOf({ 'index.html': 'a folder of that name on the PC' }) });
      const leaks = svcLog.filter(l => /named a place in the server's data folder/.test(l)).length;
      const needsBefore = pc.needs.length;
      const { result: gl } = await callG(pc, 'widget_get', { id: 'everywhere' });
      ok(gl && gl.ok && !('sourceDir' in gl) && pc.needs.length === needsBefore && widgetSeen.at(-1).pcSource === '' && !('fromPc' in gl), 'a global widget: the PC is not asked for a folder, and none is laid over it', JSON.stringify(gl));
      ok(gl.onPc.length === 1 && /^This widget is global: its files are kept on the server, in no project folder, and nothing on this PC is read for it \(not \.crundi\/widgets\/everywhere either\)\. From this chat it is changed by what a call carries/.test(gl.onPc[0]) && !/the widget's files are the ones in/.test(JSON.stringify(gl)) && gl.next[0].startsWith('Give its markup with widget_open html'),
        '...one note says what is so, and what to do next agrees with it', JSON.stringify({ onPc: gl.onPc, next: gl.next }));
      ok(noServerPath(gl) && !JSON.stringify(gl).includes('(a file on the server)') && svcLog.filter(l => /named a place in the server's data folder/.test(l)).length === leaks, '...no place of the server\'s is in it, and leaving its folder out is not logged as a leak');
      // Made global from a PC chat: the PC's folder is brought up once more for that call, and not read after it.
      const { result: sc } = await callG(pc, 'widget_scope', { id: 'build-status', global: true });
      ok(sc && sc.ok && sc.scope === 'global' && !('sourceDir' in sc) && !('leftInProject' in sc) && !/sourceDir|leftInProject/.test(sc.note) && /^Now global: .* Its files were copied into Crundi's own data on the server \(with what was in \.crundi\/widgets\/build-status on this PC, brought up once more for this call\)/.test(sc.note)
        && sc.onPc.length === 1 && /^This widget is global: /.test(sc.onPc[0]) && noServerPath(sc) && !JSON.stringify(sc).includes('(a file on the server)'),
        'widget_scope to global from a PC chat: the tool\'s own note is put in the PC\'s terms and agrees with the one note beside it', JSON.stringify(sc));
      // Back in its project: the folder on the PC counts again, and the answer says so.
      const { result: sp } = await callG(pc, 'widget_scope', { id: 'build-status', global: false });
      ok(sp && sp.ok && sp.scope === 'project' && sp.sourceDir === '.crundi/widgets/build-status' && /^Back in its project only: on the server/.test(sp.note) && sp.onPc.length === 1 && /are laid over the widget at the next widget_open, widget_get or widget_render/.test(sp.onPc[0]) && noServerPath(sp),
        'widget_scope back to the project: the folder is named as the chat has it, and it says the PC\'s files are laid over it at the next widget call', JSON.stringify(sp));
    }
  }

  // (The stub above answers in widget-api.js's and workers-jobs.js's own words and shapes: held to the sources, so a change there shows here.)
  {
    const api = readFileSync(new URL('../src/widget-api.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    const jobs = readFileSync(new URL('../src/workers-jobs.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n'); // a Windows checkout has CRLF
    ok(api.includes("next.push('Edit the files in sourceDir; the widget reloads on save. Call widget_render to see it before you say it is done.')") && api.includes("(a body fragment: markup, <style>, <script>). It hot-reloads on save.`)")
      && api.includes("store.mergeSourceFrom(alias, id, a.pcSource ? String(a.pcSource) : null, { by: typeof a.pcBy === 'string' ? a.pcBy : '' })") && api.includes('const gone = pc.from.removed.filter((f) => !anew.includes(f));') && api.includes('if (gone.length) r.removedWithPc = gone;') && api.includes('if (pc.came) r.fromPc = pc.from.files;') && /if \(FINISHED\.has\(j\.state\)\) return \{ ok: true, job: view\(j\) \};/.test(jobs) && /return \{ ok: true, job: view\(j\) \};\n  \}/.test(jobs),
      'the widget tool\'s "next" lines, its laying of the PC\'s folder over the source, and the shape of a cancelled job are as the checks above take them to be');
  }

  // ── What the tools say of themselves in a chat on a PC ──
  {
    pc.send({ type: 'mcp.list', chat: G, req: 'tools1' });
    const t = await until(() => pc.of('mcp.tools').find(m => m.req === 'tools1'));
    const d = (n) => (t.tools.find(x => x.name === n) || {}).description || '';
    ok(/brings a copy of that one file to this PC/.test(d('media_list')) && !/absolute on-disk path/.test(d('media_list')) && /where it is HERE/.test(d('media_get')) && /copy of the job's files on this PC/.test(d('worker_job')) && /on this PC/.test(d('widget_open')),
      'the tool list of a chat on a PC says what the paths are there', d('media_list').slice(0, 200));
    // widget_scope's own words speak of a "new sourceDir in the result": in a PC chat the answer has none.
    ok(/^Make a widget global, or put a global one back in its project\./.test(d('widget_scope')) && !/sourceDir/.test(d('widget_scope')) && /nothing on this PC is read for the widget, no folder is named in the answer/.test(d('widget_scope')) && /are laid over it at the next widget_open, widget_get or widget_render/.test(d('widget_scope')),
      'widget_scope says what is so in a chat on a PC: no sourceDir, nothing on the PC read once it is global', d('widget_scope'));
    const plain = (await import('../src/mcp-tools.js')).listedTools({ inChat: true }).find(x => x.name === 'widget_scope');
    ok(plain && /new sourceDir in the result/.test(plain.description), '(a chat on the server is still told of the new sourceDir, which it gets)');
  }

  // ── An older worker: plain words, nothing of the server's handed out ──
  {
    const ko = joinPc('Older PC', 'dev-older');
    const older = givePc(ko.key, { caps: ['info', 'terminal', 'pause', 'jobs', 'chats', 'source-errors', 'mcp-files'] });
    await older.ready; await until(() => older.of('welcome')[0]);
    const O = (await ui.create('proj', { where: `worker:${ko.id}`, sessionMode: 'new' })).id;
    await until(() => older.of('chat.spawn', O)[0]);
    older.send({ type: 'chat.started', chat: O, pid: 602 });
    await until(() => svc.chats.view(O)?.state === 'running');
    const { result: mg } = await callG(older, 'media_get', { id: item.id }, { chat: O });
    ok(mg && mg.ok === false && mg.error === 'media_get needs the worker on Older PC to be updated: it cannot take files from the server yet. Nothing was sent, and no path on the server is given in its place.' && noServerPath(mg),
      'media_get with a worker from before this: it says the worker needs updating, and gives no path', JSON.stringify(mg));
    const { result: ml } = await callG(older, 'media_list', {}, { chat: O });
    const { result: wj } = await callG(older, 'worker_job', { job: 'j1' }, { chat: O });
    ok(ml && ml.ok && ml.items.every(i => !('path' in i)) && wj && wj.ok && wj.state === 'done' && !('path' in wj.artifacts) && /needs the worker on Older PC to be updated/.test(wj.artifacts.notBrought) && !('log' in wj) && noServerPath(ml) && noServerPath(wj),
      'media_list and worker_job there: answered, with no path of the server\'s', JSON.stringify(wj.artifacts));
    const wn = older.needs.length;
    const { result: wo } = await callG(older, 'widget_open', { id: 'older-one', html: '<i>x</i>' }, { chat: O });
    ok(wo && wo.ok && !('sourceDir' in wo) && older.needs.length === wn && /its worker needs updating before files on this PC are used for a widget/.test(wo.onPc[0]) && /widget_open with html, manifest and fixtures/.test(wo.onPc[0]) && noServerPath(wo)
      && wo.next[0] === 'Change it with widget_open (html, manifest, fixtures) and widget_set_data. Call widget_render to see it before you say it is done.',
      'a widget there: no folder is named or fetched, and the answer says what does work (what a call carries, pushed data)', JSON.stringify(wo));
    ok(older.of('mcp.give').length === 0, 'that worker is never sent the new messages');
    ui.close(O);
    try { older.ws.close(); } catch { /* gone */ }
  }
  ui.close(G);
  try { pc.ws.close(); } catch { /* gone */ }
  pathToolStub = null;
}

ui.closeAll();
svc.dispose();
for (const w of [nc, old]) { try { w.ws.close(); } catch { /* gone */ } }
server.close();
await sleep(50);
try { rmSync(dir, { recursive: true, force: true }); } catch { /* temp */ }
console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
