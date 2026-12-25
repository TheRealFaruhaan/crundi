#!/usr/bin/env node
/**
 * test-claude-340.mjs — what Claude Code 2.1.322 to 2.1.340 changed for Crundi
 * (the pin moved from 2.1.321), with a stand-in `claude` that records what it
 * is started with and what it is sent, and plays recorded result messages.
 *
 * Covers:
 *   - 2.1.340 asks before every mv in accept-edits mode: Bash(mv *) is allowed
 *     up front for factory chats (--allowedTools) and for collaborators (their
 *     settings), so a rename reaches neither the Director nor the owner;
 *   - 2.1.337 ends a run with is_error: true under subtype "success" when auto
 *     mode could not check an action: the chat shows a failed turn with the
 *     reason (the shape every client already draws as an error), a scheduled
 *     chat reports "failed" and stays open, and a factory step says why;
 *   - 2.1.340's auto mode refuses MCP browser actions its safety check flags:
 *     the refusal is shown on the tool, with what and why, on every client;
 *   - 2.1.332 takes a mid-turn message as the person's unless it is marked
 *     isSynthetic: relayed text is marked, the person's own typing is not;
 *   - stream lines Crundi has no use for (keep_alive, hook heartbeats) add
 *     nothing to the chat; the lifecycle hook prints nothing (it edits no
 *     tool input); the project's .mcp.json names its server exactly "crundi".
 * The stand-in is a POSIX script: on Windows this is skipped, and said.
 *
 * Run: node scripts/test-claude-340.mjs
 */

import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, delimiter, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'crundi-340-'));
writeFileSync(join(tmp, 'env'), '');
process.env.DATA_DIR = join(tmp, 'data');
process.env.DOTENV_PATH = join(tmp, 'env');
mkdirSync(process.env.DATA_DIR, { recursive: true });
process.env.PROJECTS_DIR = join(tmp, 'projects');
mkdirSync(join(tmp, 'projects', 'proj'), { recursive: true });
writeFileSync(join(tmp, 'projects', 'proj', 'a.txt'), 'a\n');
process.env.HOME = process.env.USERPROFILE = join(tmp, 'home');
mkdirSync(join(tmp, 'home', '.local', 'bin'), { recursive: true });
process.env.PATH = join(tmp, 'home', '.local', 'bin') + delimiter + process.env.PATH;
process.env.FACTORY_WORKTREES_DIR = join(tmp, 'worktrees');
for (const k of ['CRUNDI_API_URL', 'CRUNDI_API_KEY', 'CRUNDI_UI_SESSION', 'CRUNDI_CHAT_ID', 'CRUNDI_TERMINAL_ID', 'CRUNDI_PROJECT', 'CRUNDI_DEV']) delete process.env[k];
process.on('exit', () => { try { rmSync(tmp, { recursive: true, force: true }); } catch { /* leave it */ } });

let failed = 0;
const ok = (c, l, d) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (c || d === undefined ? '' : ' -> ' + d)); if (!c) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(20); } return null; };
const src = (f) => readFileSync(join(root, 'src', f), 'utf8');

// ─── Renames are allowed up front (2.1.340) ───
{
  const P = await import('../src/factory-permissions.js');
  const A = await import('../src/access-policy.js');
  ok(P.ALLOW_RULES.includes('Bash(mv *)'), 'mv: a factory chat is started with Bash(mv *) allowed');
  ok(!P.DENY_RULES.some(r => /^Bash\(mv\b/.test(r)) && P.DENY_RULES.includes('Bash(sudo:*)'), 'mv: the deny list still stands and does not take it back');
  const s = A.collaboratorSettings({ root: join(tmp, 'projects', 'proj'), home: process.env.HOME });
  ok(s.permissions.allow.includes('Bash(mv *)') && s.permissions.allow.some(r => r.startsWith('mcp__crundi__')), 'mv: a collaborator\'s settings allow Bash(mv *) beside their tools');
  ok(/'--permission-mode', 'acceptEdits'/.test(src('claude-ui.js')), 'mv: collaborators still run in accept-edits mode');
}

// ─── Scheduled chats: a failed last turn is "failed", and the chat stays ───
{
  const { runScheduledChat } = await import('../src/scheduled-chat.js');
  const fakeUi = (why) => {
    const calls = { close: 0, background: [] };
    let handler = null;
    return { calls,
      async create() { return { ok: true, id: 'job1' }; },
      on(id, h) { handler = h; }, off() { handler = null; },
      sendMessage() { setTimeout(() => handler && handler({ type: 'state', state: 'working' }), 5); setTimeout(() => handler && handler({ type: 'state', state: 'idle' }), 10); },
      lastTurnOutput() { return ''; }, lastTurnFailed() { return why; },
      close() { calls.close++; return { ok: true }; }, setBackground(id, on) { calls.background.push(on); return { ok: true }; } };
  };
  const run = async (ui) => { const sent = []; const r = await runScheduledChat({ schedule: { name: 'Job', project: 'p', action: { kind: 'chat', prompt: 'do it' } }, claudeUi: ui, settleMs: 20, maxRunMs: 2000, notify: (outcome, label, text) => sent.push({ outcome, text }) }); return { r, sent }; };
  const bad = fakeUi('Auto mode could not check this action: mcp__crundi__browser_click');
  const a = await run(bad);
  ok(a.r.ok === false && a.r.outcome === 'failed' && /could not check/.test(a.r.error) && a.sent.length === 1 && a.sent[0].outcome === 'failed' && /could not check/.test(a.sent[0].text), 'scheduled chat: a run whose last turn failed is reported as failed, once, with the reason', JSON.stringify(a));
  ok(bad.calls.close === 1, 'scheduled chat: its chat is closed all the same, so a schedule that fails every time piles up no open chats');
  // Five firings that all fail: five reports, five chats closed, none left open.
  { const many = fakeUi('it was stopped or broke off before it finished'); let reports = 0; for (let i = 0; i < 5; i++) { const x = await run(many); if (x.r.outcome === 'failed' && x.sent.length === 1) reports++; }
    ok(reports === 5 && many.calls.close === 5, 'scheduled chat: five failing firings give five reports and leave nothing open'); }
  // A stop by the usage limit goes the way it always did: reported with what the turn said, closed, not "failed".
  { const lim = fakeUi('Claude usage limit reached. Your limit will reset at 3am.'); lim.lastTurnLimited = () => true; const x = await run(lim);
    ok(x.r.ok && x.r.outcome === 'finished' && x.sent.length === 1 && x.sent[0].outcome === 'finished' && lim.calls.close === 1, 'scheduled chat: a usage-limit stop behaves as before this change (finished, reported, closed)', JSON.stringify(x)); }
  const good = fakeUi('');
  const b = await run(good);
  ok(b.r.ok && b.r.outcome === 'finished' && good.calls.close === 1, 'scheduled chat: a clean run still finishes and closes');
  const old = fakeUi(''); delete old.lastTurnFailed;
  ok((await run(old)).r.outcome === 'finished', 'scheduled chat: a chat layer without the new call behaves as before');
  ok(/outcome === 'failed' \?/.test(src('index.js')), 'scheduled chat: the report has words for a failed run');
}

if (process.platform === 'win32') {
  console.log('SKIP  the chat layer against the stand-in claude: it is a POSIX script. NOT verified on Windows.');
} else {
  const LOG = join(tmp, 'wire.log'), ARGS = join(tmp, 'args.log');
  const fakeClaude = `#!/usr/bin/env node
const fs = require('fs');
const args = process.argv.slice(2);
if (args.includes('--version')) { console.log('2.1.340 (Claude Code)'); process.exit(0); }
fs.appendFileSync(${JSON.stringify(ARGS)}, JSON.stringify(args) + '\\n');
if (!args.includes('stream-json')) { process.stdin.resume(); setInterval(() => {}, 1000); } else {
  const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
  require('readline').createInterface({ input: process.stdin }).on('line', (line) => {
    let m; try { m = JSON.parse(line); } catch { return; }
    if (m.type === 'control_request') {
      const sub = m.request && m.request.subtype;
      out({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response: sub === 'initialize' ? { commands: [], models: [] } : {} } });
      return;
    }
    if (m.type !== 'user') return;
    fs.appendFileSync(${JSON.stringify(LOG)}, line + '\\n');
    const text = m.message.content.map(c => c.text || '').join(' ');
    out({ type: 'system', subtype: 'init', session_id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', tools: [] });
    if (/KEEPALIVE/.test(text)) {
      out({ type: 'keep_alive' });
      out({ type: 'system', subtype: 'hook_started', hook_id: 'h1', hook_name: 'PreToolUse' });
      out({ type: 'system', subtype: 'hook_progress', hook_id: 'h1', stdout: 'still here' });
      out({ type: 'some_kind_from_the_future', anything: true });
    }
    if (/BLOCKED/.test(text)) {
      // Recorded shape of auto mode refusing an MCP browser action its safety check flags (2.1.340): the call comes back as an error result with the reason.
      out({ type: 'assistant', message: { id: 'b' + Date.now(), role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_block1', name: 'mcp__crundi__browser_click', input: { key: 'server:1', text: 'Delete account' } }] }, parent_tool_use_id: null });
      out({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_block1', is_error: true, content: 'Permission for this action was denied. Reason: auto mode blocked mcp__crundi__browser_click: clicking "Delete account" is a destructive browser action that was not asked for.' }] }, parent_tool_use_id: null });
    }
    out({ type: 'assistant', message: { id: 'a' + Date.now(), role: 'assistant', content: [{ type: 'text', text: /FAILQUIET/.test(text) ? 'Trying the browser.' : /BLOCKED/.test(text) ? 'I could not click it: auto mode refused that browser action.' : 'Done.' }] }, parent_tool_use_id: null });
    // Recorded shapes: 2.1.337's quiet failure, an ordinary error, and success.
    if (/FAILQUIET/.test(text)) out({ type: 'result', subtype: 'success', is_error: true, result: 'Auto mode could not check this action, so it was not run: mcp__crundi__browser_click', num_turns: 1, total_cost_usd: 0.01, duration_ms: 1200 });
    else if (/FAILEMPTY/.test(text)) out({ type: 'result', subtype: 'success', is_error: true, num_turns: 1, total_cost_usd: 0 });
    else if (/FAILBARE/.test(text)) out({ type: 'result', subtype: 'error_during_execution', is_error: true, num_turns: 1, total_cost_usd: 0 });
    else if (/LIMITSTOP/.test(text)) out({ type: 'result', subtype: 'success', is_error: true, result: 'Claude usage limit reached. Your limit will reset at 3am.', num_turns: 1, total_cost_usd: 0 });
    else if (/FAILLOUD/.test(text)) out({ type: 'result', subtype: 'error_max_turns', is_error: true, result: 'Reached the turn limit', num_turns: 9, total_cost_usd: 0 });
    else out({ type: 'result', subtype: 'success', is_error: false, result: 'Done.', num_turns: 1, total_cost_usd: 0.01, duration_ms: 900 });
  });
}
`;
  writeFileSync(join(tmp, 'home', '.local', 'bin', 'claude'), fakeClaude, { mode: 0o755 });
  const { createClaudeUiSessions } = await import('../src/claude-ui.js');
  const ui = createClaudeUiSessions({});
  const c = await ui.create('proj', { title: 'Chat' });
  ok(c.ok, 'the chat starts (the stand-in claude)', JSON.stringify(c));
  const id = c.id;
  const entries = () => (ui.history(id) || {}).messages || [];
  const results = () => entries().filter(e => e.kind === 'result');
  const turn = async (text, opts) => { const n = results().length; const r = ui.sendMessage(id, text, opts); if (!r.ok) throw new Error(r.error); await until(() => results().length > n); await sleep(30); return results().at(-1); };

  // ─── A turn that failed under "success" (2.1.337) ───
  let r = await turn('hello');
  ok(r.subtype === 'success' && !r.isError && r.text === '' && ui.lastTurnFailed(id) === '', 'result: a turn that worked reads as before');
  r = await turn('FAILQUIET open the page');
  ok(r.subtype === 'error' && r.isError === true && /^This turn failed: Auto mode could not check this action/.test(r.text) && /browser_click/.test(r.text), 'result: is_error under subtype "success" is a failed turn with its reason, never "done"', JSON.stringify(r));
  ok(r.subtype !== 'success' && !!r.text, 'result: in the shape the web, the compact chat page and the app already draw as an error (subtype other than success, with a text)');
  ok(/could not check/.test(ui.lastTurnFailed(id)), 'result: and whoever watches the chat without reading it can ask why');
  r = await turn('FAILEMPTY');
  ok(r.subtype === 'error' && r.text === 'This turn failed and gave no reason.', 'result: a failure without a reason still says it failed');
  r = await turn('FAILLOUD');
  ok(r.subtype === 'error_max_turns' && r.text === 'Reached the turn limit' && ui.lastTurnFailed(id) === 'Reached the turn limit', 'result: an error with its own subtype reads as it always did');
  r = await turn('FAILBARE');
  ok(r.subtype === 'error_during_execution' && r.text === 'This turn failed: it was stopped or broke off before it finished.' && ui.lastTurnFailed(id) === 'it was stopped or broke off before it finished' && !/error_during_execution/.test(r.text + ui.lastTurnFailed(id)),
    'result: a bare error subtype is said in words, never shown raw', JSON.stringify(r));
  ok(ui.lastTurnLimited(id) === false, 'result: none of these is a usage-limit stop');
  r = await turn('LIMITSTOP');
  ok(ui.lastTurnLimited(id) === true && /usage limit reached/.test(ui.lastTurnFailed(id)), 'result: a stop by the account\'s usage limit is told apart from a failed turn');
  r = await turn('fine again');
  ok(ui.lastTurnLimited(id) === false, 'result: and the next good turn clears that too');
  ok(r.subtype === 'success' && ui.lastTurnFailed(id) === '', 'result: the next good turn clears it');
  // The clients' own rule, so the claim above is checked against their code.
  ok(/if \(e\.subtype && e\.subtype !== 'success'\) \{\s*node\.appendChild\(el\('div', 'cc-error', esc\(e\.text \|\| e\.subtype\)\)\);/.test(readFileSync(join(root, 'app', 'vendor', 'claude-chat.js'), 'utf8')), 'result: the web and the compact chat page (one renderer) draw that as an error box');
  ok(/if \(e\.subtype\.isNotEmpty\(\) && e\.subtype != "success"\) \{ ErrorBox\(e\.text\.ifEmpty \{ e\.subtype \}\); return \}/.test(readFileSync(join(root, 'android/app/src/main/java/mv/obitech/crundi/ui/chats/ChatEntries.kt'), 'utf8')), 'result: and so does the Android app');

  // ─── Auto mode refusing a browser action (2.1.340): shown plainly, not a silent stop ───
  {
    const n = entries().length;
    r = await turn('BLOCKED click the button');
    const tool = entries().slice(n).find(e => e.kind === 'tool');
    ok(tool && /browser_click/.test(tool.name) && tool.isError === true && tool.status === 'done' && /auto mode blocked mcp__crundi__browser_click/.test(tool.result) && /destructive browser action/.test(tool.result),
      'auto mode: a browser action it refuses is shown on the tool as an error, with what was refused and why', JSON.stringify(tool).slice(0, 300));
    ok(r.subtype === 'success' && entries().slice(n).some(e => e.kind === 'assistant-text' && /refused/.test(e.text)), 'auto mode: and the turn goes on to say so (no silent stop)');
    ok((() => { const c = readFileSync(join(root, 'app', 'vendor', 'claude-chat.js'), 'utf8'); return /\(e\.isError \? ' is-err' : ''\)/.test(c) && /return \{ html: 'failed', cls: 'is-bad' \}/.test(c) && /'cc-tdetail__out ds-mono' \+ \(e\.isError \? ' is-bad' : ''\)/.test(c); })() && (() => { const k = readFileSync(join(root, 'android/app/src/main/java/mv/obitech/crundi/ui/chats/ChatEntries.kt'), 'utf8'); return /if \(e\.isError\) return ToolResultWords\("failed", bad = true\)/.test(k) && /color = if \(e\.isError\) DsColors\.Bad/.test(k); })(),
      'auto mode: the web, the compact chat page and the app all mark such a tool as failed and show its text');
  }

  // ─── Lines Crundi has no use for ───
  const before = entries().length;
  r = await turn('KEEPALIVE please');
  const added = entries().slice(before).map(e => e.kind);
  ok(r.subtype === 'success' && added.join() === 'user,assistant-text,result', 'stream: keep_alive, hook heartbeats and unknown kinds add nothing to the chat', added.join());

  // ─── Relayed text is marked, the person's typing is not (2.1.332) ───
  await turn('typed by the person');
  await turn('passed on by a manager', { synthetic: true });
  await turn('typed by the owner in a collaborator chat', { by: 'owner' });
  const wire = readFileSync(LOG, 'utf8').trim().split('\n').map(l => JSON.parse(l));
  const sent = (t) => wire.find(m => m.message.content[0].text.includes(t));
  ok(sent('typed by the person') && !('isSynthetic' in sent('typed by the person')) && !('isSynthetic' in sent('typed by the owner')), 'synthetic: what the person types goes out unmarked');
  ok(sent('passed on by a manager').isSynthetic === true && sent('passed on by a manager').type === 'user' && sent('passed on by a manager').message.role === 'user', 'synthetic: relayed text goes out as a user message marked isSynthetic: true');
  ok(wire.every(m => m.type === 'user' && typeof m.uuid === 'string'), 'synthetic: the rest of the message is unchanged (an older Claude Code just ignores the field)');
  const runner = src('factory-runner.js'), web = src('webapp.js'), hooks = src('schedule-hooks.js');
  ok((runner.match(/, \{ synthetic: true \}\);/g) || []).length >= 3 && /send: \(id, text, opts\) => claudeUi\.sendMessage\(id, text, opts && opts\.synthetic \? \{ synthetic: true \} : \{\}\)/.test(runner), 'synthetic: a manager\'s or the Director\'s factory_message and a trigger firing mid-run are relayed as such');
  ok((web.match(/by: 'owner', synthetic: true/g) || []).length === 2 && /by: 'collaborator', synthetic: true/.test(web) && (hooks.match(/synthetic: true/g) || []).length === 2, 'synthetic: so are Cru, an answer Crundi posts into a collaborator\'s chat, and what a webhook brings');
  ok(/const sent = claudeUi\.sendMessage\(sid, body\.text, \{ by: isConfined\(principal\) \? 'collaborator' : 'owner' \}\);/.test(web) && /claudeUi\.sendMessage\(id, prompt\);/.test(src('scheduled-chat.js')), 'synthetic: the chat\'s own send route and a schedule\'s own prompt stay the person\'s');

  // ─── How it is started ───
  const started = readFileSync(ARGS, 'utf8').trim().split('\n').map(l => JSON.parse(l)).find(a => a.includes('stream-json'));
  ok(started.includes('--input-format') && started.includes('--permission-prompt-tool'), 'launch: the chat is started over stream-json with Crundi answering permission prompts');
  ui.closeAll();
  await sleep(100);
}

// ─── A factory step whose turn failed says why ───
{
  const { createFactoryRunner } = await import('../src/factory-runner.js');
  const { standard, fakeTeam } = await import('./factory-fixtures.mjs');
  const P = await import('../src/factory-permissions.js');
  const dir = join(tmp, 'projects', 'fac');
  mkdirSync(dir, { recursive: true });
  const g = (a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: dir });
  g(['init', '-q', '-b', 'dev']); writeFileSync(join(dir, 'a.txt'), 'a\n'); g(['add', '.']); g(['commit', '-qm', 'i']);
  let fails = 2, first = true, letGo;
  const secondTry = new Promise((res) => { letGo = res; });
  const old = () => { const f = standard(); f.roster[0].name = 'Manager'; return f; };   // a factory from before the rename
  const team = fakeTeam({
    manager: async (msg) => (msg.includes('answers.dPlan') ? { payload: { summary: 'plan', answers: { dPlan: 'yes' }, ...(first ? (first = false, { findings: [{ text: 'Mind the header', blocking: false }] }) : {}) } } : null),
    // Fails at once, fails again when let go, then hands off.
    planner: async () => { if (fails === 1) await secondTry; return fails-- > 0 ? { idle: true } : { payload: { summary: 'Planned at last' } }; },
  });
  const WHY = 'Auto mode could not check this action, so it was not run: Bash(rm -rf build)';
  team.agents.lastTurnFailed = (id) => (team.sessions.get(id)?.employeeId === 'planner' ? WHY : '');
  const r = createFactoryRunner({ dataDir: process.env.DATA_DIR, agents: team.agents, getProject: () => ({ path: dir }), getFactory: () => ({ factory: old() }), settleMs: 30 });
  team.setRunner(r);
  const st = await r.startRun({ project: 'fac', factoryId: 'x', task: 'Plan it' });
  ok(st.ok, 'factory: the run starts', st.error);
  const planner = await until(() => team.of('planner')[0]);
  ok((planner.allowedTools || []).includes('Bash(mv *)') && P.ALLOW_RULES.every(x => planner.allowedTools.includes(x)), 'factory: an employee\'s chat is started with Bash(mv *) among its allowed tools');
  await until(() => planner.msgs.length >= 2);
  ok(/Your last turn ended with an error and the step is not done: Auto mode could not check this action/.test(planner.msgs[1]) && /escalate/.test(planner.msgs[1]), 'factory: an employee whose turn failed is told so with the reason (not "you ended your turn without handing off")');
  ok(/Planner's turn failed: Auto mode could not check/.test(r.getRun(st.run.id).error || ''), 'factory: the run shows the failed step and its reason', r.getRun(st.run.id).error);
  const mgr = team.of('manager')[0];
  letGo();
  await until(() => mgr.msgs.some(m => /step failed twice/.test(m)));
  ok((r.getRun(st.run.id).error || '') === '' && r.getRun(st.run.id).history.filter(h => h.type === 'step-failed').length === 2, 'factory: once the step is taken from that person (failed twice), the run no longer shows the failed turn; its two lines stay in the history', r.getRun(st.run.id).error);
  ok(mgr.msgs.some(m => /Planner's step failed twice\. The last turn ended with an error: Auto mode could not check/.test(m)), 'factory: failing again, it goes to the Director with the reason');
  // The run's history has a line for each failed turn (both timelines show it), and the run stops showing the error once that person hands off.
  await until(() => (r.getRun(st.run.id).history || []).some(h => h.type === 'handoff' && h.by === 'planner'));
  const run = r.getRun(st.run.id);
  const lines = run.history.filter(h => h.type === 'step-failed');
  ok(lines.length === 2 && lines.every(h => h.by === 'planner' && /Auto mode could not check/.test(h.reason)), 'factory: each failed turn is a line of the run\'s history, with who and why', JSON.stringify(lines).slice(0, 200));
  ok((run.error || '') === '', 'factory: once that person has handed off, the run no longer shows the failed turn', run.error);
  ok(/case 'step-failed': return \{ k: 'escalate', main: `\$\{who\(ev\.employeeId\)\}'s turn failed`/.test(readFileSync(join(root, 'tools/factory-flow/src/Viewer.jsx'), 'utf8')) && /"step-failed"/.test(readFileSync(join(root, 'android/app/src/main/java/mv/obitech/crundi/ui/planning/FactoryPane.kt'), 'utf8') + readFileSync(join(root, 'android/app/src/main/java/mv/obitech/crundi/ui/planning/FactoryRun.kt'), 'utf8')),
    'factory: the web timeline and the app\'s both have words for that line');
  ok(run.findings.length === 1 && run.findings[0].by === 'Director', 'factory: a finding filed by an old factory\'s top person reads "Director"', JSON.stringify(run.findings));
  // A run that finishes while someone's failed turn was still showing: the finished run shows none.
  {
    const dir2 = join(tmp, 'projects', 'fac2');
    mkdirSync(dir2, { recursive: true });
    const g2 = (a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: dir2 });
    g2(['init', '-q', '-b', 'dev']); writeFileSync(join(dir2, 'a.txt'), 'a\n'); g2(['add', '.']); g2(['commit', '-qm', 'i']);
    let dirTurns = 0;
    const t2 = fakeTeam({ manager: async (msg) => (msg.includes('call factory_handoff') ? (++dirTurns === 1 ? { idle: true } : { payload: { summary: 'Nothing to do', finish: true } }) : null) });
    t2.agents.lastTurnFailed = () => (dirTurns === 1 ? 'it was stopped or broke off before it finished' : '');
    const r2 = createFactoryRunner({ dataDir: process.env.DATA_DIR, agents: t2.agents, getProject: () => ({ path: dir2 }), getFactory: () => ({ factory: standard() }), settleMs: 30 });
    t2.setRunner(r2);
    const s2 = await r2.startRun({ project: 'fac2', factoryId: 'x', task: 'Finish at once' });
    await until(() => /Director's turn failed/.test(r2.getRun(s2.run.id).error || ''));
    ok(/Director's turn failed: it was stopped/.test(r2.getRun(s2.run.id).error || ''), 'factory: the Director\'s own failed turn shows on the run');
    const d = t2.of('manager')[0];
    const fin = await r2.handoff(d.id, { summary: 'Nothing to do', finish: true });
    await until(() => r2.getRun(s2.run.id).status === 'finishing');
    ok(fin.ok && r2.getRun(s2.run.id).status === 'finishing' && (r2.getRun(s2.run.id).error || '') === '', 'factory: a finished run shows no failed turn', r2.getRun(s2.run.id).error);
    r2.dispose();
  }
  // A failed turn is settled when that person's step is cancelled by someone else's escalation (the fan-out is stopped).
  // The Frontend dev's turn fails and it never hands off; the Backend dev escalates; the Frontend dev's step is cancelled; the Planner starts working.
  {
    const dir3 = join(tmp, 'projects', 'fac3');
    mkdirSync(dir3, { recursive: true });
    const g3 = (a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: dir3 });
    g3(['init', '-q', '-b', 'dev']); writeFileSync(join(dir3, 'a.txt'), 'a\n'); g3(['add', '.']); g3(['commit', '-qm', 'i']);
    let beGo; const beWait = new Promise((res) => { beGo = res; });
    let feTurns = 0;
    const t3 = fakeTeam({
      manager: async (msg) => {
        if (!msg.includes('call factory_handoff')) return null;
        if (/escalated: I cannot/.test(msg)) return { payload: { summary: 'plan instead', answers: { dPlan: 'yes' } } };
        return { payload: { summary: 'build', answers: { dPlan: 'no', dWho: ['ui', 'backend'] } } };
      },
      fe: async () => (++feTurns === 1 ? { idle: true } : null),
      be: async () => { await beWait; return { payload: { escalate: 'I cannot' } }; },
      planner: async () => null,   // working
    });
    t3.agents.lastTurnFailed = (id) => (t3.sessions.get(id)?.employeeId === 'fe' ? 'it was stopped or broke off before it finished' : '');
    const r3 = createFactoryRunner({ dataDir: process.env.DATA_DIR, agents: t3.agents, getProject: () => ({ path: dir3 }), getFactory: () => ({ factory: standard() }), settleMs: 30 });
    t3.setRunner(r3);
    const s3 = await r3.startRun({ project: 'fac3', factoryId: 'x', task: 'Build it' });
    await until(() => /Frontend dev's turn failed/.test(r3.getRun(s3.run.id).error || ''));
    ok(/Frontend dev's turn failed: it was stopped/.test(r3.getRun(s3.run.id).error || ''), 'factory: a failed turn is on the run');
    beGo();
    await until(() => t3.of('planner')[0] && t3.of('planner')[0].msgs.length);
    const run3 = r3.getRun(s3.run.id);
    ok(t3.of('fe')[0].msgs.some(m => /Your current step was cancelled/.test(m)) && run3.tokens.some(x => x.employeeId === 'planner' && x.status === 'work'), 'factory: someone else\'s escalation cancels that person\'s step, and the Planner is working');
    ok((run3.error || '') === '' && run3.history.filter(h => h.type === 'step-failed').length === 1 && !run3.history.some(h => h.type === 'handoff' && h.by === 'fe'), 'factory: the run no longer shows the failed turn of a step that was cancelled; its line is still in the history', run3.error);
    r3.dispose();
  }
  // Another error has taken the failed turn's place when it is settled: that other error stays (only the failed turn's own text is ever cleared).
  // The Web agent's turn fails; then the UI agent is started on a PC this server does not know (a different error on the run); then the Web
  // agent stops a second time without handing off and its step is taken away.
  {
    const dir4 = join(tmp, 'projects', 'fac4');
    mkdirSync(dir4, { recursive: true });
    const g4 = (a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: dir4 });
    g4(['init', '-q', '-b', 'dev']); writeFileSync(join(dir4, 'a.txt'), 'a\n'); g4(['add', '.']); g4(['commit', '-qm', 'i']);
    const { branched } = await import('./factory-fixtures.mjs');
    const f4 = () => { const f = branched(); f.roster.find(x => x.id === 'uia').runsOn = 'Ghost PC'; return f; };
    let leadGo, waGo; const leadWait = new Promise((res) => { leadGo = res; }); const waWait = new Promise((res) => { waGo = res; });
    let waTurns = 0, waFailed = true;
    const t4 = fakeTeam({
      manager: async (msg) => (msg.includes('call factory_handoff') && /"Mobile": not sent yet/.test(msg) ? { payload: { summary: 'go', send: ['Mobile', 'Web'] } } : null),
      lead: async (msg) => { if (!msg.includes('call factory_handoff') || !/"UI": not sent yet/.test(msg)) return null; await leadWait; return { payload: { summary: 'ui', send: ['UI'] } }; },
      wa: async () => { if (++waTurns === 1) return { idle: true }; await waWait; waFailed = false; return { idle: true }; },
      uia: async () => null,
    });
    t4.agents.lastTurnFailed = (id) => (t4.sessions.get(id)?.employeeId === 'wa' && waFailed ? 'it was stopped or broke off before it finished' : '');
    const r4 = createFactoryRunner({ dataDir: process.env.DATA_DIR, agents: t4.agents, getProject: () => ({ path: dir4 }), getFactory: () => ({ factory: f4() }), settleMs: 30,
      workersApi: { resolve: () => null, isOnline: () => false, onChange: () => () => {}, chatEnd: () => null, pullChat: async () => ({ ok: true }) } });
    t4.setRunner(r4);
    const s4 = await r4.startRun({ project: 'fac4', factoryId: 'x', task: 'Ship it' });
    await until(() => /Web agent's turn failed/.test(r4.getRun(s4.run.id).error || ''));
    leadGo();
    await until(() => /Ghost PC/.test(r4.getRun(s4.run.id).error || ''));
    const other = r4.getRun(s4.run.id).error || '';
    ok(/UI agent runs on "Ghost PC", a PC this server does not know/.test(other) && !/turn failed/.test(other), 'factory: another error has taken the failed turn\'s place on the run', other);
    waGo();
    await until(() => r4.getRun(s4.run.id).history.some(h => h.type === 'branch-back' && h.escalated));
    ok(r4.getRun(s4.run.id).error === other && r4.getRun(s4.run.id).history.some(h => h.type === 'step-failed' && h.by === 'wa'), 'factory: when the Web agent\'s step is then taken away, that other error is still there: only the failed turn\'s own text is ever cleared', r4.getRun(s4.run.id).error);
    r4.dispose();
  }
  // The sweep's other doors: the run stopped by the person, and a step moved to this server from a PC that stayed away.
  {
    const mk = (name) => { const d = join(tmp, 'projects', name); mkdirSync(d, { recursive: true }); const g = (a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: d }); g(['init', '-q', '-b', 'dev']); writeFileSync(join(d, 'a.txt'), 'a\n'); g(['add', '.']); g(['commit', '-qm', 'i']); return d; };
    const WHY5 = 'it was stopped or broke off before it finished';
    const people = () => { let feTurns = 0; return fakeTeam({
      manager: async (msg) => (msg.includes('answers.dPlan') ? { payload: { summary: 'ui', answers: { dPlan: 'no', dWho: ['ui'] } } } : null),
      fe: async () => (++feTurns === 1 ? { idle: true } : null),
    }); };
    const failedOf = (team) => (id) => { const s = team.sessions.get(id); return s && s.employeeId === 'fe' && s.msgs.length <= 2 && !s.second ? WHY5 : ''; };
    // (1) Stopped by the person.
    {
      const team = people(); team.agents.lastTurnFailed = failedOf(team);
      const rr = createFactoryRunner({ dataDir: process.env.DATA_DIR, agents: team.agents, getProject: () => ({ path: mk('fac5') }), getFactory: () => ({ factory: standard() }), settleMs: 30 });
      team.setRunner(rr);
      const s = await rr.startRun({ project: 'fac5', factoryId: 'x', task: 'Do it' });
      await until(() => /Frontend dev's turn failed/.test(rr.getRun(s.run.id).error || ''));
      const stop = await rr.stopRun(s.run.id);
      const run = rr.getRun(s.run.id);
      ok(stop.ok && run.status === 'stopped' && (run.error || '') === '' && run.history.some(h => h.type === 'step-failed' && h.by === 'fe'), 'factory: a run stopped by the person shows no failed turn; its line is in the history', run.error);
      rr.dispose();
    }
    // (2) Moved to this server, with the run not paused, and with it paused because the Director's PC is the one away.
    const fakePcs = () => { const online = new Map([['w1', true]]); const cbs = new Set(); return {
      api: { chatEnd: () => null, resolve: (q) => (/^(w1|laptop)$/i.test(String(q)) ? { id: 'w1', name: 'Laptop', online: !!online.get('w1') } : null), isOnline: (id) => !!online.get(id), onChange: (cb) => { cbs.add(cb); return () => cbs.delete(cb); }, pullChat: async () => ({ ok: true }) },
      async set(on) { online.set('w1', on); for (const cb of cbs) cb('w1', on); await sleep(80); } }; };
    for (const directorToo of [false, true]) {
      const label = directorToo ? 'the run paused because the Director\'s PC is the one away' : 'the run not paused';
      const team = people(); team.agents.lastTurnFailed = failedOf(team);
      const pcs = fakePcs();
      const f = () => { const x = standard(); x.settings = { presets: [] }; x.roster.find(p => p.id === 'fe').runsOn = 'Laptop'; if (directorToo) x.roster.find(p => p.id === 'manager').runsOn = 'Laptop'; return x; };
      const name = directorToo ? 'fac7' : 'fac6';
      const rr = createFactoryRunner({ dataDir: process.env.DATA_DIR, agents: team.agents, getProject: () => ({ path: mk(name) }), getFactory: () => ({ factory: f() }), settleMs: 30, workersApi: pcs.api });
      team.setRunner(rr);
      const s = await rr.startRun({ project: name, factoryId: 'x', task: 'Do it' });
      await until(() => /Frontend dev's turn failed/.test(rr.getRun(s.run.id).error || ''));
      const feBefore = team.of('fe').length;
      await pcs.set(false);
      ok(/Frontend dev's turn failed/.test(rr.getRun(s.run.id).error || '') && (!!rr.getRun(s.run.id).paused === directorToo), `factory: the PC goes away with a failed turn showing (${label})`);
      const mv = await rr.moveToServer(s.run.id, { worker: 'w1' });
      await until(() => team.of('fe').length > feBefore && team.of('fe').at(-1).msgs.length > 0);
      const run = rr.getRun(s.run.id);
      ok(mv.ok && team.of('fe').length > feBefore && !team.of('fe').at(-1).where && (run.error || '') === '' && run.history.some(h => h.type === 'step-failed' && h.by === 'fe'),
        `factory: moved to this server, the step starts again and the run shows no failed turn (${label})`, (mv.error || '') + ' | ' + run.error);
      rr.dispose();
    }
    // (3) The PC comes back. The person's chat ended while it was away: the step starts again in a new chat.
    {
      const team = people(); team.agents.lastTurnFailed = failedOf(team);
      const pcs = fakePcs();
      const f = () => { const x = standard(); x.settings = { presets: [] }; x.roster.find(p => p.id === 'fe').runsOn = 'Laptop'; return x; };
      const rr = createFactoryRunner({ dataDir: process.env.DATA_DIR, agents: team.agents, getProject: () => ({ path: mk('fac8') }), getFactory: () => ({ factory: f() }), settleMs: 30, workersApi: pcs.api });
      team.setRunner(rr);
      const s = await rr.startRun({ project: 'fac8', factoryId: 'x', task: 'Do it' });
      await until(() => /Frontend dev's turn failed/.test(rr.getRun(s.run.id).error || ''));
      await pcs.set(false);
      const before = team.of('fe').length;
      for (const c of team.of('fe')) team.agents.close(c.id);
      ok(/Frontend dev's turn failed/.test(rr.getRun(s.run.id).error || ''), 'factory: the PC is away and the person\'s chat has ended, the failed turn still showing');
      await pcs.set(true);
      await until(() => team.of('fe').length > before && team.of('fe').at(-1).msgs.length > 0);
      const run = rr.getRun(s.run.id);
      ok(team.of('fe').length > before && team.of('fe').at(-1).alive && (run.error || '') === '' && run.history.some(h => h.type === 'step-failed' && h.by === 'fe'), 'factory: the PC is back, the step starts again in a new chat and the run shows no failed turn; its line is in the history', run.error);
      rr.dispose();
    }
    // (4) The PC comes back and the step is gone meanwhile (someone else's escalation cancelled it while the PC was away).
    {
      let feTurns = 0, beGo4; const beWait4 = new Promise((res) => { beGo4 = res; });
      const team = fakeTeam({
        manager: async (msg) => (msg.includes('answers.dPlan') && !/escalated/.test(msg) ? { payload: { summary: 'both', answers: { dPlan: 'no', dWho: ['ui', 'backend'] } } } : null),
        fe: async () => (++feTurns === 1 ? { idle: true } : null),
        be: async () => { await beWait4; return { payload: { escalate: 'I cannot' } }; },
      });
      team.agents.lastTurnFailed = failedOf(team);
      const pcs = fakePcs();
      const f = () => { const x = standard(); x.settings = { presets: [] }; x.roster.find(p => p.id === 'fe').runsOn = 'Laptop'; return x; };
      const rr = createFactoryRunner({ dataDir: process.env.DATA_DIR, agents: team.agents, getProject: () => ({ path: mk('fac9') }), getFactory: () => ({ factory: f() }), settleMs: 30, workersApi: pcs.api });
      team.setRunner(rr);
      const s = await rr.startRun({ project: 'fac9', factoryId: 'x', task: 'Do it' });
      await until(() => /Frontend dev's turn failed/.test(rr.getRun(s.run.id).error || ''));
      await pcs.set(false);
      beGo4();
      await until(() => team.of('manager')[0].msgs.some(m => /escalated: I cannot/.test(m)));
      await pcs.set(true);
      await sleep(120);
      const run = rr.getRun(s.run.id);
      ok(!run.tokens.some(x => x.employeeId === 'fe') && (run.error || '') === '' && run.history.some(h => h.type === 'step-failed' && h.by === 'fe'), 'factory: the PC is back and the step is gone meanwhile: the run shows no failed turn; its line is in the history', run.error);
      rr.dispose();
    }
    // (5) The Director's own turn fails, then it hands someone a job: the Director has acted, the failed turn is behind it.
    {
      let turns = 0;
      const team = fakeTeam({ manager: async (msg) => (msg.includes('call factory_handoff') && ++turns === 1 ? { idle: true } : null), be: async () => null });
      team.agents.lastTurnFailed = (id) => (team.sessions.get(id)?.employeeId === 'manager' ? WHY5 : '');
      const rr = createFactoryRunner({ dataDir: process.env.DATA_DIR, agents: team.agents, getProject: () => ({ path: mk('fac10') }), getFactory: () => ({ factory: standard() }), settleMs: 30 });
      team.setRunner(rr);
      const s = await rr.startRun({ project: 'fac10', factoryId: 'x', task: 'Do it' });
      await until(() => /Director's turn failed/.test(rr.getRun(s.run.id).error || ''));
      const d = await rr.delegateJob(team.of('manager')[0].id, 'Backend dev', 'Look at it');
      const run = rr.getRun(s.run.id);
      ok(d.ok && (run.error || '') === '' && run.history.some(h => h.type === 'step-failed' && h.by === 'manager'), 'factory: the Director hands out a job after its own failed turn: the run shows no failed turn; its line is in the history', (d.error || '') + ' | ' + run.error);
      rr.dispose();
    }
    // (6) The person whose turn failed goes on after being told, and hands off: that settles it (the plain door).
    {
      let turns = 0;
      const team = fakeTeam({
        manager: async (msg) => (msg.includes('answers.dPlan') ? { payload: { summary: 'ui', answers: { dPlan: 'no', dWho: ['ui'] } } } : null),
        fe: async () => (++turns === 1 ? { idle: true } : { payload: { summary: 'UI done after all' } }),
      });
      let handedOff = false;
      team.agents.lastTurnFailed = (id) => (team.sessions.get(id)?.employeeId === 'fe' && !handedOff ? WHY5 : '');
      const rr = createFactoryRunner({ dataDir: process.env.DATA_DIR, agents: team.agents, getProject: () => ({ path: mk('fac11') }), getFactory: () => ({ factory: standard() }), settleMs: 400 });
      team.setRunner(rr);
      const s = await rr.startRun({ project: 'fac11', factoryId: 'x', task: 'Do it' });
      await until(() => (rr.getRun(s.run.id).history || []).some(h => h.type === 'handoff' && h.by === 'fe'));
      handedOff = true;
      const run = rr.getRun(s.run.id);
      ok(run.history.filter(h => h.type === 'step-failed' && h.by === 'fe').length === 1 && !run.history.some(h => h.type === 'escalate') && (run.error || '') === '',
        'factory: the person whose turn failed hands off after being told: the run shows no failed turn (failed once, never escalated); its line is in the history', run.error);
      rr.dispose();
    }
  }
  r.dispose();
}

// ─── The lifecycle hook edits nothing; the project's MCP server is named exactly ───
{
  const out = execFileSync('node', [join(root, 'src', 'claude-hook.js'), 'working'], { input: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'ls' } }), env: { ...process.env, CRUNDI_TERMINAL_ID: '', CRUNDI_API_URL: '', CRUNDI_API_KEY: '' } }).toString();
  ok(out === '', 'hooks: Crundi\'s PreToolUse hook prints nothing: it reports a state and never edits a tool\'s input');
  const { writeMcpConfig } = await import('../src/claude-terminals.js');
  const proj = join(tmp, 'projects', 'proj');
  writeMcpConfig(proj, 'http://127.0.0.1:1', 'k', 'proj');
  const mcp = JSON.parse(readFileSync(join(proj, '.mcp.json'), 'utf8'));
  ok(Object.keys(mcp.mcpServers).join() === 'crundi', 'mcp: the project\'s .mcp.json names its server exactly "crundi"', Object.keys(mcp.mcpServers || {}).join());
  const P = await import('../src/factory-permissions.js');
  ok(P.ALLOW_RULES.filter(x => x.startsWith('mcp__')).every(x => x.startsWith('mcp__crundi__')), 'mcp: and every rule that names its tools uses that exact name');
  // No shipped skill is anywhere near the 64 KB frontmatter limit.
  const { readdirSync } = await import('node:fs');
  const sizes = readdirSync(join(root, 'skills')).map(d => join(root, 'skills', d, 'SKILL.md')).filter(f => existsSync(f)).map(f => { const t = readFileSync(f, 'utf8'); const m = /^---\n([\s\S]*?)\n---/.exec(t); return m ? Buffer.byteLength(m[1]) : 0; });
  ok(sizes.length > 0 && Math.max(...sizes) < 8 * 1024, `skills: the largest frontmatter of the ${sizes.length} shipped skills is ${Math.max(...sizes)} bytes, far below 64 KB`);
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  // 2.1.340's changes are what this file holds Crundi to; a later tested version keeps them.
  const atLeast = (v, min) => { const a = String(v || '').split('.').map(Number), b = min.split('.').map(Number); for (let i = 0; i < 3; i++) { if ((a[i] || 0) !== b[i]) return (a[i] || 0) > b[i]; } return true; };
  ok(atLeast(pkg.claudeTestedVersion, '2.1.340'), 'pin: package.json says the tested Claude Code is 2.1.340 or later', pkg.claudeTestedVersion);
}

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
