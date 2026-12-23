#!/usr/bin/env node
// The server both halves of a picture pair are taken from (docs/build/redesign-8.md
// 11.2): the stub server (tools/stub-server.sh: a stand-in Claude, its own data)
// with the seed of shots-seed.mjs, two chats and a terminal, and in front of it
// the proxy that puts it in a scene (shots-front.mjs).
//
//   node native-v2/test/tools/shots-server.mjs up <port>      the stub on <port>, the front on <port + 1>
//   node native-v2/test/tools/shots-server.mjs down <port>    stops both and removes their folder
//
// `up` prints the front's address and ends; both go on by themselves. Sign in
// with what /tmp/crundi-devtest-<port>/session.json holds, or GET <front>/__shots.
// On the owner's PC: through tools/pc-run.sh.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const [cmd, p] = process.argv.slice(2), port = Number(p);
if (!/^(up|down)$/.test(cmd || '') || !(port > 1024) || (port >= 7480 && port <= 7599)) { console.error('usage: shots-server.mjs up|down <port>'); process.exit(2); }
const D = `/tmp/crundi-devtest-${port}`, S = `http://127.0.0.1:${port}`;

const stop = async (file) => {
  let pid = 0;
  try { pid = Number(readFileSync(file, 'utf8')); } catch { return; }
  // Ours only: a PID left by a crash may be somebody else's by now.
  let line = ''; try { line = readFileSync(`/proc/${pid}/cmdline`, 'utf8'); } catch { return; }
  if (!/shots-front\.mjs|src\/index\.js/.test(line)) return;
  try { process.kill(pid); } catch { return; }
  for (let i = 0; i < 50; i++) { try { process.kill(pid, 0); } catch { return; } await sleep(200); }
  console.error(`pid ${pid} did not stop`);
};
const down = async () => { await stop(`${D}/front.pid`); await stop(`${D}/server.pid`); for (const d of [D, `${D}-home`]) rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); };

if (cmd === 'down') { await down(); console.log(`stopped, ${D} removed`); process.exit(0); }

await down();
if (execFileSync('ss', ['-ltnH', `sport = :${port + 1}`]).toString().trim()) { console.error(`port ${port + 1} (the front's) is taken; pick another port`); process.exit(1); }
execFileSync(here('../../tools/stub-server.sh'), [String(port)], { stdio: 'inherit', env: { ...process.env, CRUNDI_TEST_SEED: here('shots-seed.mjs') } });

// ─── What only a running server can make: the sign-in, the chats, a terminal ───
let token = '';
const call = async (method, path, body) => {
  const r = await fetch(S + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || d.ok === false) throw new Error(`${method} ${path}: ${d.error || r.status}`);
  return d;
};
const password = 'harbour lights at dusk';
const auth = await call('POST', '/api/auth/setup', { method: 'password', password });
token = auth.token;
await call('POST', '/api/projects/reorder', { order: ['harbour', 'atlas'] }).catch(() => {});
const idle = async (id) => { for (let i = 0; i < 100; i++) { await sleep(300); const s = (await call('GET', '/api/state')).terminals.find((t) => t.id === id); if (s && s.agentState !== 'working' && s.agentState !== 'starting') return; } throw new Error(`the chat ${id} never came to rest`); };
const chat = async (project, title, ...asks) => {
  const c = await call('POST', '/api/ui-sessions/create', { project, title: 'Chat' });
  for (const text of asks) { await call('POST', `/api/ui-sessions/${c.id}/send`, { text }); await sleep(500); await idle(c.id); }
  await call('POST', `/api/ui-sessions/${c.id}/rename`, { title });
  return c.id;
};
const harbour = await chat('harbour', 'Tides page', 'Use tools: what is in this folder?', 'List the numbers one to ten as words');
const atlas = await chat('atlas', 'Route planner', 'How does a hash map work?');
// A short prompt, the same on every machine (one that wraps is written again at each new width), on a clean screen.
writeFileSync(`${D}-home/.bashrc`, "PS1='harbour$ '\nclear\nls\n");
const term = (await call('POST', '/api/terminals/create', { project: 'harbour', shell: true })).id;
await call('POST', `/api/terminals/${term}/rename`, { title: 'Shell' });

const session = { server: S, front: `http://127.0.0.1:${port + 1}`, port, password, secret: auth.totpSecret, token, refreshToken: auth.refreshToken, chat: harbour, atlasChat: atlas, terminal: term, at: Date.now() };
// What the later deliveries' seeds make on the running server (shots-seed.mjs says how).
for (const f of readdirSync(new URL('.', import.meta.url)).sort()) if (/^shots-seed-.+\.mjs$/.test(f)) Object.assign(session, await (await import('./' + f)).after?.({ call, chat, session }));
writeFileSync(`${D}/session.json`, JSON.stringify(session, null, 2), { mode: 0o600 });
const log = openSync(`${D}/front.log`, 'a');
const f = spawn(process.execPath, [here('shots-front.mjs'), String(port + 1), String(port), `${D}/session.json`], { detached: true, stdio: ['ignore', log, log] });
writeFileSync(`${D}/front.pid`, String(f.pid));
f.unref();
for (let i = 0; i < 50 && !(await fetch(session.front + '/__shots').then((r) => r.ok, () => false)); i++) await sleep(100);
console.log(`front   ${session.front}   (scenes: GET /__shots)\nserver  ${S}\nsession ${D}/session.json`);
process.exit(existsSync(`${D}/front.pid`) ? 0 : 1);
