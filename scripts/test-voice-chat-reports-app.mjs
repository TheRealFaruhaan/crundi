#!/usr/bin/env node
/**
 * test-voice-chat-reports-app.mjs: Cru's chat reports on a real web app, in
 * process, on 127.0.0.1 and a port the system picks (the rules themselves are
 * test-voice-chat-reports.mjs). The chats are made up, and Claude's API is a
 * small server here that writes down what Cru was asked: no real call is
 * made. The waits of 30 s and 20 s are shortened.
 *   - held when the last server stopped: told once after the start;
 *   - three turns of a followed chat: one report with all three; a turn
 *     without words is not given the words of the turn before;
 *   - a question: at once, with the turn held before it and how to answer it;
 *   - a chat that broke off in the middle of a turn is told;
 *   - a step of Cru's own job waits for kid mode to end, a followed chat's
 *     turns go to the phone meanwhile.
 *
 * Run: node scripts/test-voice-chat-reports-app.mjs
 */
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import http from 'node:http';

const tmp = mkdtempSync(join(tmpdir(), 'crundi-chat-reports-app-'));
for (const k of Object.keys(process.env)) if (/^(TELEGRAM|CLOUDFLARE|CF_|CRUNDI_|ANTHROPIC|DEEPGRAM|OPENAI)/.test(k)) delete process.env[k];
const data = process.env.DATA_DIR = join(tmp, 'data');
mkdirSync(data, { recursive: true });
process.env.DOTENV_PATH = join(tmp, 'env');
writeFileSync(process.env.DOTENV_PATH, '');
const home = join(tmp, 'home');
mkdirSync(home, { recursive: true });
process.env.HOME = process.env.USERPROFILE = home;
process.env.CLAUDE_CONFIG_DIR = join(tmp, 'claude-config');
process.env.PROJECTS_DIR = join(tmp, 'projects');
mkdirSync(join(tmp, 'projects', 'shop'), { recursive: true });
process.env.HOMEPOOL_DISABLE = '1';
process.env.DISABLE_TUNNEL = '1';
process.env.WEB_HOST = '127.0.0.1';
process.env.DEEPGRAM_HOST = '127.0.0.1';   // no timing of the real ones

let failed = 0;
const ok = (c, l, d) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (c || d === undefined ? '' : ' -> ' + d)); if (!c) failed++; };
const realTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms, ...a) => realTimeout(fn, ms > 29_000 && ms <= 30_000 ? 500 : ms > 19_000 && ms <= 20_000 ? 300 : ms, ...a);
const sleep = (ms) => new Promise((r) => realTimeout(r, ms));
const until = async (fn, ms = 8000) => { for (let t = 0; t < ms && !fn(); t += 25) await sleep(25); return fn(); };

// Claude's API, played here.
const asked = [];
const api = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    let b = {}; try { b = JSON.parse(body); } catch { /* not a message */ }
    const last = (b.messages || []).filter((m) => m.role === 'user').pop();
    const text = last ? (typeof last.content === 'string' ? last.content : (last.content || []).map((x) => x.text || '').join(' ')) : '';
    if (/\[(Report|Wake-up)/.test(text)) asked.push(text);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: b.model || 'x', stop_reason: 'end_turn', content: [{ type: 'text', text: 'Told, Sir.' }], usage: { input_tokens: 1, output_tokens: 1 } }));
  });
});
await new Promise((r) => api.listen(0, '127.0.0.1', r));
process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${api.address().port}`;

writeFileSync(join(data, 'projects.json'), JSON.stringify({ shop: { path: join(tmp, 'projects', 'shop'), name: 'Shop' } }));
writeFileSync(join(data, 'voice-watches.json'), JSON.stringify({
  f: { title: 'API', project: 'shop', follow: true, held: { turns: [{ text: 'before the restart', at: 1 }], more: 0, asks: [], said: '', firstAt: 1 } },
  j: { title: 'Card work', project: 'shop', follow: true },
  once: { title: 'Once', project: 'shop', follow: false },
}));
writeFileSync(join(data, 'voice-jobs.json'), JSON.stringify({ jobs: [{ id: 'job_1', project: 'shop', taskId: 't1', title: 'Dark mode', chatId: 'j', status: 'running', startedAt: Date.now(), updatedAt: Date.now(), notes: [] }], queue: [] }));

const settings = await import('../src/voice/settings.js');
settings.updateSettings({ anthropicKey: 'sk-ant-test-not-a-key', brain: 'api' });
const { config } = await import('../src/config.js');
config.tlsMode = 'off'; config.webPort = 0; config.webHost = '127.0.0.1';
const { createClaudeUiSessions } = await import('../src/claude-ui.js');
const { createWebApp } = await import('../src/webapp.js');

// Three made-up chats in front of the real session keeper.
const real = createClaudeUiSessions({});
const chats = new Map(['f', 'j', 'once'].map((id) => [id, { state: 'idle', running: true, pending: [], messages: [] }]));
const on = { onTurnEnd: [], onPendingChange: [], onChatEnded: [] };
const claudeUi = new Proxy(real, { get(t, k) {
  if (on[k]) return (cb) => { on[k].push(cb); };
  if (k === 'list') return () => [...chats].map(([id, c]) => ({ id, project: 'shop', title: id, kind: 'ui', order: 0, status: c.running ? 'running' : 'exited', agentState: c.running ? c.state : null, pending: c.pending, collaborator: null, factory: null }));
  if (k === 'history') return (id) => (chats.has(id) ? { id, messages: chats.get(id).messages } : null);
  if (k === 'meta') return (id) => (chats.has(id) ? { id, alias: 'shop', running: chats.get(id).running, state: chats.get(id).state } : null);
  return t[k];
} });
const end = (id, text) => {
  const c = chats.get(id); c.state = 'idle';
  c.messages.push(...(text ? [{ kind: 'assistant-text', text }] : [{ kind: 'tool' }]), { kind: 'result', subtype: 'success', text: '' });
  for (const cb of on.onTurnEnd) cb(id, c.messages);
};

const app = createWebApp({ config, claudeTerminals: null, claudeUi, bot: null, mcpDispatch: async () => ({}), serverLogs: [], onServerLog: () => {}, getChatId: () => null, setChatId: () => {} });
await app.start(0);
const held = (id) => { const s = JSON.parse(readFileSync(join(data, 'voice-watches.json'), 'utf-8')); return s[id] && s[id].held; };

try {
  ok(await until(() => asked.length === 1) && /the "API" chat in shop has finished its turn\. Its last message: "before the restart"/.test(asked[0]), 'held when the last server stopped: told after the start', asked.join('\n'));
  ok(await until(() => !held('f')), 'and off the disk once told');

  end('f', 'one'); end('f', ''); end('f', 'three');
  ok(await until(() => asked.length === 2), 'three turns wake Cru');
  await sleep(900);
  ok(asked.length === 2 && /finished 3 turns, one after another.*1\) "one" 2\) \(it said nothing\) 3\) "three"/.test(asked[1]), 'once, with all three', asked.slice(1).join('\n'));

  end('f', 'four');
  const f = chats.get('f');
  f.state = 'needs-input'; f.messages.push({ kind: 'assistant-text', text: 'I need a port.' });
  f.pending = [{ id: 'p1', requestId: 'r1', kind: 'question', status: 'pending', input: { questions: [{ question: 'Which port?', options: [{ label: '4000' }, { label: '5000' }] }] } }];
  for (const cb of on.onPendingChange) cb('f');
  ok(await until(() => asked.length === 3, 400), 'a question goes at once');
  ok(/waiting on the owner: a question: "Which port\?".*Its last message: "I need a port\.".*Before that it finished a turn, saying: "four"\..*answer_chat_prompt, requestId r1/.test(asked[2]), 'with the turn held before it, and how to answer', asked[2]);
  f.pending = []; f.state = 'idle';
  await sleep(900);
  ok(asked.length === 3, 'and nothing is told twice', asked.slice(3).join('\n'));

  const c = chats.get('once');
  c.state = 'working'; c.running = false; c.messages.push({ kind: 'assistant-text', text: 'Half way.' });
  for (const cb of on.onChatEnded) cb('once', 'exit');
  ok(await until(() => asked.length === 4) && /Half way\. \(broken off: its Claude Code ended before the turn was finished\)/.test(asked[3]), 'a chat that broke off in a turn is told', asked[3]);

  settings.setKidPinHash('test');
  ok(settings.setKidOn(true, 'test').ok, 'kid mode on');
  end('j', 'step done'); end('f', 'five');
  await sleep(2600);
  ok(asked.length === 4, 'kid mode: Cru is not asked', asked.slice(4).join('\n'));
  ok(!!held('j') && !held('f'), 'her job\'s step waits, the followed chat\'s turn went to the phone');
  settings.setKidOn(false, 'test');
  ok(await until(() => asked.length === 5) && /\[Wake-up.*step done.*This chat is your job job_1/s.test(asked[4]), 'after kid mode the step reaches her, as a step of her job', asked[4]);
  ok(await until(() => !held('j')), 'and nothing is left held');

  app.savePanes();
  end('f', 'while stopping');
  await sleep(800);
  ok(asked.length === 5 && held('f').turns[0].text === 'while stopping', 'a turn that ends while the server stops is kept for the next start');
} catch (err) {
  ok(false, 'the test ran', err && err.stack);
}
console.log(failed ? `\n${failed} FAILED` : '\nAll passed');
try { rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* a temp folder */ }
process.exit(failed ? 1 : 0);
