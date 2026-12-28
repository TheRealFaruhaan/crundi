/**
 * fake-claude.mjs — a stand-in `claude` for the chat tests (test-chat-launch,
 * test-chat-effort, test-chat-times): a node script put first on PATH that
 * records how it was started and every control request it is sent, and
 * answers them the way Claude Code 2.1.347 does (docs/build/redesign-3.md,
 * 2.7): initialize (with the captured models), get_settings (applied: model,
 * effort, ultracode, ultracodeAvailable), apply_flag_settings,
 * get_context_usage, set_permission_mode (bypass refused unless launched with
 * an allow or skip flag), set_model. A user message gets system/init, one
 * text block and a result; "HOLD" in it keeps the turn running for
 * FAKE_HOLD_MS (default 1500) first; "NOLOGIN" answers as Claude Code does
 * when it is not signed in (error authentication_failed), and so does every
 * message while FAKE_LOGIN_FILE is set and missing ("auth login" makes it). For looking at
 * the transcript in a dev Crundi (not used by the tests): "DEMO" answers with
 * thinking, tool calls (Read, Grep, Edit with a diff, a failed Bash, TodoWrite)
 * and Markdown; "ASK" asks two questions (AskUserQuestion) and "PERM" asks to
 * run a command, each holding the turn until Crundi answers; "HOMEPOOL" asks
 * the server for homepool access through /api/mcp/call, as the tool bridge does;
 * "HANG" stops in the middle of a turn: thinking still streaming, an agent with a call of its own and a Bash, none of
 * them ever answered (with FAKE_LATE=1 it says one more call as it is ended, which arrives after its exit);
 * "SUGGEST" sends a predicted next message after the turn, and FAKE_SIDE_ANSWER
 * answers side questions (a recap), to try the cards above the composer.
 * FAKE_PER_TURN_EFFORT=0 reports the effort as no longer sent per turn (the model menu's closing line).
 * "/autocompact <n|auto>" answers as Claude Code 2.1.347 does over stream-json (docs/build/redesign-4.md,
 * 2.8): no replay, a lone result (num_turns 0, the cost unchanged) with its words, and the window changes
 * at once; with CLAUDE_CODE_AUTO_COMPACT_WINDOW set it refuses in Claude Code's words. Each launch's
 * CLAUDE_CODE_AUTO_COMPACT_WINDOW (null when unset) is recorded (envs()).
 *
 * It is a POSIX script (#!/usr/bin/env node): a test on Windows skips the
 * parts that need it, and says so.
 */

import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname, delimiter } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

/**
 * Put the stand-in on PATH under <home>/.local/bin/claude.
 * @returns {{ argsLog: string, ctlLog: string, wireLog: string, launches: () => string[][], controls: () => object[], wire: () => object[] }}
 */
export function installFakeClaude(tmp, home) {
  const bin = join(home, '.local', 'bin');
  mkdirSync(bin, { recursive: true });
  process.env.PATH = bin + delimiter + process.env.PATH;
  const argsLog = join(tmp, 'claude-args.log');
  const ctlLog = join(tmp, 'claude-control.log');
  const wireLog = join(tmp, 'claude-wire.log');
  const envLog = join(tmp, 'claude-env.log');
  const models = JSON.parse(readFileSync(join(here, 'fixtures', 'claude-init-models-2.1.347.json'), 'utf8')).models;
  const script = `#!/usr/bin/env node
const fs = require('fs');
const args = process.argv.slice(2);
if (args.includes('--version')) { console.log('2.1.347 (Claude Code)'); process.exit(0); }
fs.appendFileSync(${JSON.stringify(argsLog)}, JSON.stringify(args) + '\\n');
fs.appendFileSync(${JSON.stringify(envLog)}, JSON.stringify({ acw: process.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW === undefined ? null : process.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW }) + '\\n');
// "auth login" as 2.1.358 does it without a terminal: the address, then the code on stdin. "good#code" signs in
// (the file FAKE_LOGIN_FILE), "bad#code" is refused, one without "#" is asked for again.
if (args[0] === 'auth' && args[1] === 'login') {
  const n = fs.readFileSync(${JSON.stringify(argsLog)}, 'utf8').split('\\n').filter((l) => l.startsWith('["auth"')).length;
  process.stdout.write("Opening browser to sign in\\u2026\\nIf the browser didn't open, visit:\\nhttps://claude.ai/oauth/authorize?try=" + n + '\\nPaste code here if prompted > ');
  let b = '';
  process.stdin.on('data', (d) => {
    b += d; if (!b.includes('\\n')) return;
    const code = b.trim(); b = '';
    if (!code.includes('#')) return console.error("That doesn't look like the full code. Copy all of it, including the # in the middle.");
    if (code !== 'good#code') { console.error("Couldn't log in: That code wasn't accepted. Sign in again to get a new code."); process.exit(1); }
    fs.writeFileSync(process.env.FAKE_LOGIN_FILE, 'in'); process.exit(0);
  });
  return;
}
if (!args.includes('stream-json')) { process.stdin.resume(); setInterval(() => {}, 1000); } else {
  const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
  const flag = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : ''; };
  const allowBypass = args.includes('--allow-dangerously-skip-permissions') || args.includes('--dangerously-skip-permissions');
  let mode = args.includes('--dangerously-skip-permissions') ? 'bypassPermissions' : (flag('--permission-mode') || 'default');
  if (mode === 'manual') mode = 'default';
  let model = flag('--model') === 'haiku-4' ? 'claude-haiku-4-5-20251001' : 'claude-opus-5-5';
  let effort = flag('--effort') || 'high';
  let ultracode = false;
  const ac = flag('--autocompact');
  let maxTokens = ac && ac !== 'auto' ? Number(ac) : 1000000;
  let acSource = ac ? 'settings' : 'model-default';
  let lastCost = 0;
  const ok = (id, response) => out({ type: 'control_response', response: { subtype: 'success', request_id: id, response } });
  const err = (id, error) => out({ type: 'control_response', response: { subtype: 'error', request_id: id, error } });
  const asks = new Map();
  let seq = 0;
  const said = (content) => out({ type: 'assistant', message: { id: 'a' + (++seq) + Date.now(), role: 'assistant', content }, parent_tool_use_id: null });
  const toolRes = (id, content, isError) => out({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content, is_error: !!isError }] }, parent_tool_use_id: null });
  const call = (name, input, result, isError) => { const id = 'toolu_' + (++seq); said([{ type: 'tool_use', id, name, input }]); toolRes(id, result, isError); return id; };
  const ask = (name, input, done) => { const id = 'toolu_' + (++seq); const rid = 'req_' + seq; said([{ type: 'tool_use', id, name, input }]); asks.set(rid, (r) => { toolRes(id, JSON.stringify(r.response || {}), false); done(); }); out({ type: 'control_request', request_id: rid, request: { subtype: 'can_use_tool', tool_name: name, input, tool_use_id: id, permission_suggestions: name === 'Bash' ? [{ type: 'addRules', rules: [{ toolName: 'Bash', ruleContent: 'npm run check' }], behavior: 'allow', destination: 'localSettings' }] : [] } }); };
  require('readline').createInterface({ input: process.stdin }).on('line', (line) => {
    let m; try { m = JSON.parse(line); } catch { return; }
    if (m.type === 'control_response') { const id = m.response && m.response.request_id; const f = asks.get(id); if (f) { asks.delete(id); f(m.response); } return; }
    if (m.type === 'control_request') {
      const r = m.request || {};
      fs.appendFileSync(${JSON.stringify(ctlLog)}, JSON.stringify(r) + '\\n');
      // FAKE_INIT_DELAY_MS: Claude Code answers initialize late (a send right after a resume comes first, F68).
      if (r.subtype === 'initialize') {
        const answer = () => ok(m.request_id, { commands: process.env.FAKE_NO_AUTOCOMPACT === '1' ? [{ name: 'compact' }] : [{ name: 'compact' }, { name: 'autocompact', argumentHint: '[auto|<tokens>]' }], models: ${JSON.stringify(models)}, current_permission_mode: mode });
        const late = Number(process.env.FAKE_INIT_DELAY_MS) || 0;
        return late > 0 ? setTimeout(answer, late) : answer();
      }
      if (r.subtype === 'get_settings') return ok(m.request_id, { applied: { model, effort, ultracode, ultracodeRequested: ultracode, ultracodeAvailable: !/haiku-4/.test(model) } });
      if (r.subtype === 'apply_flag_settings') {
        const st = r.settings || {};
        // FAKE_EFFORT_CAP=max:xhigh: a model that caps a level (Claude Code reports the one it took).
        const cap = String(process.env.FAKE_EFFORT_CAP || '').split(':');
        if (st.effortLevel) effort = cap[1] && st.effortLevel === cap[0] ? cap[1] : st.effortLevel;
        if (typeof st.ultracode === 'boolean') ultracode = st.ultracode;
        return ok(m.request_id, {});
      }
      if (r.subtype === 'get_context_usage') return ok(m.request_id, { totalTokens: 136000, maxTokens, rawMaxTokens: /haiku-4/.test(model) ? 200000 : 1000000, autocompactSource: process.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW ? 'env' : acSource, categories: [{ id: 'messages', tokens: 100000 }, { id: 'autocompact_buffer', tokens: 33000 }] });
      if (r.subtype === 'set_permission_mode') {
        if (r.mode === 'bypassPermissions' && !allowBypass) return err(m.request_id, 'Cannot set permission mode to bypassPermissions because the session was not launched with --dangerously-skip-permissions');
        mode = r.mode === 'manual' ? 'default' : r.mode;
        return ok(m.request_id, { mode });
      }
      // FAKE_SIDE_ANSWER: what a side question (a recap, /btw) is answered with, for trying the recap card in a dev Crundi.
      if (r.subtype === 'side_question' && process.env.FAKE_SIDE_ANSWER) return ok(m.request_id, { response: process.env.FAKE_SIDE_ANSWER });
      if (r.subtype === 'set_model') { if (r.model === 'haiku-4') model = 'claude-haiku-4-5-20251001'; else if (r.model) model = 'claude-' + r.model + '-5-5'; return ok(m.request_id, {}); }
      return ok(m.request_id, {});
    }
    if (m.type !== 'user') return;
    fs.appendFileSync(${JSON.stringify(wireLog)}, line + '\\n');
    const content = m.message.content;
    const text = typeof content === 'string' ? content : (content || []).map(c => c.text || '').join(' ');
    const slash = /^\\/autocompact(?:\\s+(\\S+))?\\s*$/.exec(text.trim());
    // A local command, as Claude Code 2.1.347 answers it run the way Crundi runs it (--replay-user-messages), measured
    // on a resumed chat and an idle one (owner's try, 18 Dec): lifecycle queued and started, system init, a
    // <synthetic> assistant message carrying local_command_run and the stdout, the command's replayed record
    // (isReplay, our uuid), the lone result (num_turns 0, duration_api_ms 0, the same words), lifecycle completed.
    const SID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    const localStart = () => {
      out({ type: 'command_lifecycle', command_uuid: m.uuid, state: 'queued', session_id: SID });
      out({ type: 'command_lifecycle', command_uuid: m.uuid, state: 'started', session_id: SID });
      out({ type: 'system', subtype: 'init', session_id: SID, model, tools: [] });
    };
    const localAnswer = (cmd, args, words) => {
      out({ type: 'assistant', parent_tool_use_id: null, session_id: SID, uuid: 'loc-' + Date.now(),
        local_command_source: '<local-command-stdout>' + words + '</local-command-stdout>', local_command_run: { command: cmd, args },
        message: { id: 'loc' + Date.now(), model: '<synthetic>', role: 'assistant', type: 'message', stop_reason: 'end_turn', content: [{ type: 'text', text: words }] } });
      out({ type: 'user', isReplay: true, uuid: m.uuid, session_id: SID, parent_tool_use_id: null,
        message: { role: 'user', content: '<command-name>/' + cmd + '</command-name>\\n            <command-message>' + cmd + '</command-message>\\n            <command-args>' + args + '</command-args>' } });
      out({ type: 'result', subtype: 'success', is_error: false, result: words, num_turns: 0, duration_api_ms: 0, total_cost_usd: lastCost, duration_ms: 3, session_id: SID });
      out({ type: 'command_lifecycle', command_uuid: m.uuid, state: 'completed', session_id: SID });
    };
    // "/cost": another local command of Claude Code's own, answered the same way.
    if (/^\\/cost\\s*$/.test(text.trim())) {
      localStart();
      return localAnswer('cost', '', 'Total cost: $0.0421');
    }
    if (slash) {
      localStart();
      const name = /haiku-4/.test(model) ? 'Haiku 4.5' : 'Opus 5.5';
      let said;
      if (process.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW) said = 'CLAUDE_CODE_AUTO_COMPACT_WINDOW is set and takes precedence. Unset it to change this setting.';
      else if (!slash[1]) said = 'Auto-compact window for ' + name + ': ' + (acSource === 'settings' ? Math.round(maxTokens / 1000) + 'k tokens (from settings)' : 'auto (400k tokens)');
      else if (slash[1] === 'auto') { maxTokens = 1000000; acSource = 'model-default'; said = 'Auto-compact window for ' + name + ' set to auto'; }
      else {
        // Claude Code's forms: a count, "500k", "1M", and 100 to 1000 as thousands (read loosely, as it does).
        const f = /^([\\d.]+)\\s*([km])?/i.exec(slash[1]) || [];
        let n = Number(f[1]) * (/m/i.test(f[2] || '') ? 1000000 : /k/i.test(f[2] || '') ? 1000 : 1);
        if (!f[2] && n >= 100 && n <= 1000) n *= 1000;
        maxTokens = Math.round(n); acSource = 'settings'; said = 'Auto-compact window for ' + name + ' set to ' + Math.round(maxTokens / 1000) + 'k tokens';
      }
      const answer = () => localAnswer('autocompact', slash[1] || '', said);
      // FAKE_AC_DELAY_MS: an answer slower than Crundi waits for (a late one, F6).
      if (Number(process.env.FAKE_AC_DELAY_MS) > 0) return setTimeout(answer, Number(process.env.FAKE_AC_DELAY_MS));
      return answer();
    }
    out({ type: 'system', subtype: 'init', session_id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', model, tools: [], per_turn_effort_active: process.env.FAKE_PER_TURN_EFFORT !== '0' });
    // "NOLOGIN": Claude Code not signed in, as 2.1.347 answers then (a
    // synthetic message with error authentication_failed, a failed result).
    if (/NOLOGIN/.test(text) || (process.env.FAKE_LOGIN_FILE && !fs.existsSync(process.env.FAKE_LOGIN_FILE))) {
      out({ type: 'assistant', message: { id: 'n' + Date.now(), model: '<synthetic>', role: 'assistant', content: [{ type: 'text', text: 'Not logged in \u00b7 Please run /login' }] }, parent_tool_use_id: null, error: 'authentication_failed' });
      return out({ type: 'result', subtype: 'success', is_error: true, result: 'Not logged in \u00b7 Please run /login', num_turns: 1, total_cost_usd: 0, duration_ms: 5 });
    }
    const fin = (t) => { said([{ type: 'text', text: t }]); lastCost = 0.0421; out({ type: 'result', subtype: 'success', is_error: false, result: t, num_turns: 3, total_cost_usd: 0.0421, duration_ms: 12400 }); };
    if (/DEMO/.test(text)) {
      said([{ type: 'thinking', thinking: 'The log row renders twice when a tool result arrives before its use. Check paint() and the entries map.' }]);
      const read1 = call('Read', { file_path: '/srv/app/src/chat.js' }, Array.from({ length: 212 }, (_, i) => (i + 1) + '\\tline ' + (i + 1)).join('\\n'));
      const grep1 = call('Grep', { pattern: 'renderEntry', path: 'src' }, 'Found 4 files\\nsrc/chat.js\\nsrc/log.js\\nsrc/page.js\\nsrc/view.js');
      out({ type: 'tool_use_summary', summary: 'Read chat.js, searched for renderEntry', preceding_tool_use_ids: [read1, grep1] });
      call('Edit', { file_path: '/srv/app/src/chat.js', old_string: 'function paint(node, e) {\\n  node.innerHTML = "";\\n  draw(node, e);\\n}', new_string: 'function paint(node, e) {\\n  node.innerHTML = "";\\n  if (seen.has(e.id)) return;\\n  seen.add(e.id);\\n  draw(node, e);\\n}' }, 'The file /srv/app/src/chat.js has been updated.');
      call('Bash', { command: 'npm test -- --grep paint', description: 'Run the paint tests' }, 'Exit code 1\\n1 failing: paint draws once', true);
      call('TodoWrite', { todos: [{ content: 'Find the double paint', status: 'completed', activeForm: 'Finding' }, { content: 'Fix paint()', status: 'in_progress', activeForm: 'Fixing paint()' }, { content: 'Run the tests', status: 'pending', activeForm: 'Running the tests' }] }, 'Todos have been modified successfully.');
      return fin('Found it: \`paint()\` ran for a result that came before its call. The fix is in \`/srv/app/src/chat.js\`:\\n\\n\`\`\`js\\nif (seen.has(e.id)) return;\\nseen.add(e.id);\\n\`\`\`\\n\\nOne test still fails; see https://example.com/issues/42.');
    }
    if (/HANG/.test(text)) {
      const agent = 'toolu_' + (++seq) + Date.now();
      said([{ type: 'tool_use', id: agent, name: 'Agent', input: { description: 'Look around', subagent_type: 'Explore', prompt: 'Look' } }]);
      out({ type: 'system', subtype: 'task_started', task_id: 'k' + agent, tool_use_id: agent, description: 'Look around', task_type: 'local_agent' });
      out({ type: 'assistant', message: { id: 'g' + Date.now(), role: 'assistant', content: [{ type: 'tool_use', id: 'in' + agent, name: 'Read', input: { file_path: 'a.txt' } }] }, parent_tool_use_id: agent });
      said([{ type: 'tool_use', id: 'toolu_' + (++seq) + Date.now(), name: 'Bash', input: { command: 'sleep 9999' } }]);
      out({ type: 'stream_event', event: { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: 'And then' } }, parent_tool_use_id: null });
      if (process.env.FAKE_LATE === '1') {
        process.on('exit', () => fs.writeSync(1, JSON.stringify({ type: 'assistant', message: { id: 'late', role: 'assistant', content: [{ type: 'text', text: 'x'.repeat(50000) }, { type: 'tool_use', id: 'toolu_late', name: 'Bash', input: { command: 'too late' } }] }, parent_tool_use_id: null }) + '\\n'));
        process.on('SIGTERM', () => process.exit(143));
      }
      return;
    }
    if (/ASK/.test(text)) {
      return ask('AskUserQuestion', { questions: [
        { question: 'Which branch should the fix go on?', header: 'Branch', multiSelect: false, options: [{ label: 'dev', description: 'The working branch; merged to main later' }, { label: 'main', description: 'Straight to the release branch' }, { label: 'A new branch', description: 'fix/paint-twice, for review' }] },
        { question: 'Which checks should run?', header: 'Checks', multiSelect: true, options: [{ label: 'Unit tests' }, { label: 'Lint' }, { label: 'Screenshots', description: 'At 1440 and 390' }] },
      ] }, () => fin('Thanks, going ahead.'));
    }
    if (/HOMEPOOL/.test(text)) {
      const id = 'toolu_' + (++seq);
      const input = { kind: 'chat', networks: ['server'], reason: 'The shop blocks this server; the price list needs a home address' };
      said([{ type: 'tool_use', id, name: 'mcp__crundi__homepool_request', input }]);
      const env = process.env;
      fetch(String(env.CRUNDI_API_URL || '').replace(/[/]$/, '') + '/api/mcp/call', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': env.CRUNDI_API_KEY || '' },
        body: JSON.stringify({ tool: 'homepool_request', args: Object.assign({ sessionId: env.CRUNDI_CHAT_ID || '', project: env.CRUNDI_PROJECT || require('path').basename(process.cwd()).toLowerCase(), chatToken: env.CRUNDI_CHAT_TOKEN || '' }, input) }) })
        .then((r) => r.text()).catch((e) => String(e)).then((t) => { toolRes(id, t, false); fin('Homepool answered.'); });
      return;
    }
    if (/PERM/.test(text)) return ask('Bash', { command: 'npm run check', description: 'Run every check' }, () => fin('Checks done.'));
    out({ type: 'assistant', message: { id: 'a' + Date.now(), role: 'assistant', content: [{ type: 'text', text: 'Done.' }] }, parent_tool_use_id: null });
    const end = () => { lastCost = 0.01; out({ type: 'result', subtype: 'success', is_error: false, result: 'Done.', num_turns: 1, total_cost_usd: 0.01, duration_ms: 900 }); };
    if (/HOLD/.test(text)) setTimeout(end, Number(process.env.FAKE_HOLD_MS) || 1500); else end();
    // "SUGGEST": Claude Code's predicted next message, after the turn.
    if (/SUGGEST/.test(text)) out({ type: 'prompt_suggestion', suggestion: 'Run the checks again and send me the screenshots at 390 wide when they pass', uuid: 'sg' + Date.now() });
  });
}
`;
  writeFileSync(join(bin, 'claude'), script, { mode: 0o755 });
  const lines = (f) => (existsSync(f) ? readFileSync(f, 'utf8').replace(/\r\n/g, '\n').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  return {
    argsLog, ctlLog, wireLog, envLog,
    envs: () => lines(envLog),
    launches: () => lines(argsLog).filter((a) => a.includes('stream-json')),
    allLaunches: () => lines(argsLog),
    controls: () => lines(ctlLog),
    wire: () => lines(wireLog),
  };
}
