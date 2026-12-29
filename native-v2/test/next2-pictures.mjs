// The Apps builder's own before-and-after pictures for next-2.md's PC parts
// (the Reviewer's pairs are his, beside the web's): the secret prompt with a
// 20-line command (E), folded Bash rows with a heredoc (E), Cru's typing box
// with one line and with four (F), the kid screen (D), a long factory
// prompt folded and open (C). The same client steps for an old build and a
// new one; what an old build cannot do (a fold) it is simply not asked.
//
//   node test/tools/shots-server.mjs up 4440
//   CRUNDI_TEST_PORT=4447 NATIVE_BIN=<a crundi-v2> \
//     tools/pc-run.sh dbus-run-session -- node test/next2-pictures.mjs 4440 <out dir> <before|after>
//
// The pictures are made small (256 colours, through python3's PIL) as
// <name>-<tag>.png. Nothing reaches a model, a voice or a microphone.
import { execFileSync, spawn } from 'node:child_process';
import { createWriteStream, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { totpNow } from '../../src/auth-password.js';
import { driver, sleep } from './lib.mjs';

const [SP, OUT, TAG] = process.argv.slice(2);
const PORT = Number(process.env.CRUNDI_TEST_PORT || 0), BIN = process.env.NATIVE_BIN;
if (!SP || !OUT || !TAG || !PORT || !BIN) { console.error('usage: CRUNDI_TEST_PORT=… NATIVE_BIN=… node test/next2-pictures.mjs <stub port> <out dir> <tag>'); process.exit(2); }
const D = `/tmp/crundi-devtest-${SP}`;
const seed = JSON.parse(readFileSync(`${D}/session.json`, 'utf8'));
const S = `http://127.0.0.1:${SP}`;
mkdirSync(OUT, { recursive: true });
const api = async (method, path, body, headers = {}) => {
  const r = await fetch(S + path, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${seed.token}`, ...headers }, body: body ? JSON.stringify(body) : undefined });
  return r.json().catch(() => ({}));
};

const configDir = mkdtempSync(join(tmpdir(), 'crundi-v2-config-next2-'));
process.on('exit', () => { try { rmSync(configDir, { recursive: true, force: true }); } catch { /* gone */ } });
writeFileSync(join(configDir, 'cru.json'), JSON.stringify({ keyboard: true, voiceOff: true, chatView: false }));
const log = createWriteStream(join(tmpdir(), `crundi-v2-next2-${TAG}.log`), { flags: 'a' });
const env = { ...process.env, CRUNDI_TEST_PORT: String(PORT), CRUNDI_CONFIG_DIR: configDir, CRUNDI_OPEN_URL_FILE: join(configDir, 'open-url.txt'), CRUNDI_WAKE_MODELS: join(configDir, 'none') };
delete env.WAYLAND_DISPLAY;
let exited = false;
const app = spawn(BIN, [], { env, stdio: ['ignore', 'pipe', 'pipe'] });
app.stdout.pipe(log); app.stderr.pipe(log);
app.on('exit', () => { exited = true; });
const d = await driver(PORT, () => !exited);
const state = async () => (await d.send({ cmd: 'state' })).state || {};
const ui = (n, ...args) => d.send({ cmd: 'ui', name: n, args: args.map(String) });
const act = (n, ...args) => ui(`desktop:${n}`, ...args);
async function until(what, test, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const s = await state(); try { if (test(s)) return s; } catch { /* not yet */ } await sleep(150); }
  console.log(`(not seen: ${what})`);
  return null;
}
async function picture(name) {
  await ui('toasts-clear');
  await sleep(600);
  const raw = join(tmpdir(), `next2-${name}-${TAG}.png`), to = resolve(OUT, `${name}-${TAG}.png`);
  const r = await d.send({ cmd: 'snapshot', path: raw });
  if (!r?.ok) return console.log(`(no picture ${name}: ${r?.error})`);
  execFileSync('python3', ['-I', '-c', 'import sys; from PIL import Image; Image.open(sys.argv[1]).convert("RGB").quantize(256).save(sys.argv[2], optimize=True)', raw, to]);
  rmSync(raw, { force: true });
  console.log(`ok    ${to}`);
}
const event = (e) => ui('chat-event', JSON.stringify(e));
const lines = (n, f) => Array.from({ length: n }, (_, i) => f(i + 1)).join('\n');

await d.send({ cmd: 'resize', w: 1280, h: 800 });
await ui('check-server', S);
await until('the login step', (s) => s.signinStep === 'Login', 20000);
await ui('sign-in-password', S, seed.password, totpNow(seed.secret));
await until('signed in', (s) => s.signedIn && s.online, 30000);
await ui('usage-clock', 'off');
await ui('select-project', 'harbour');
await until('Harbour open', (s) => s.project === 'harbour');
const chat = `live:${seed.chat}`;
await until('its chat', (s) => s.panes?.includes(chat));
await ui('pane-focus', chat);
await sleep(800);

// ─── E: folded Bash rows, one with a 20-line heredoc ───
const heredoc = `cat > notes.txt <<'EOF'\n${lines(20, (i) => `line ${i} of the harbour notes`)}\nEOF`;
await event({ type: 'entry', entry: { id: 'n2-u1', kind: 'user', text: 'Write the notes and list the folder.' } });
await event({ type: 'entry', entry: { id: 'n2-t1', kind: 'tool', name: 'Bash', toolUseId: 'n2-tu1', input: { command: heredoc, description: 'Write the notes' }, status: 'done', result: '' } });
await event({ type: 'entry', entry: { id: 'n2-t2', kind: 'tool', name: 'Bash', toolUseId: 'n2-tu2', input: { command: 'ls -la' }, status: 'done', result: 'notes.txt  tides.html' } });
await event({ type: 'entry', entry: { id: 'n2-a1', kind: 'assistant-text', text: 'The notes are written: 20 lines in notes.txt.' } });
await sleep(800);
await ui('log-jump');
await picture('bash-heredoc');

// ─── C: a long factory prompt (Crundi's), folded and open ───
const prompt = lines(28, (i) => i === 1 ? 'You are the Director of the factory "Harbour night market". Read the plan first.' : `${i}. Step ${i} of the plan: check the stalls' hours against the map, then write what changed in the notes for the morning.`);
await event({ type: 'entry', entry: { id: 'n2-u2', kind: 'user', by: 'system', text: prompt } });
await event({ type: 'entry', entry: { id: 'n2-a2', kind: 'assistant-text', text: 'Reading the plan.' } });
await sleep(800);
await ui('log-show', 'n2-u2');
await ui('log-jump');
await sleep(400);
await picture('factory-prompt-folded');
const fold = (s) => (s.log?.rows || []).find((r) => r.id === 'n2-u2')?.fold;
if (fold(await state())) {
  await ui('log-show', 'n2-u2');
  await ui('fold-toggle', 'n2-u2');
  await until('open', (s) => fold(s)?.open, 4000);
  await picture('factory-prompt-open');
  await ui('fold-toggle', 'n2-u2');
}

// ─── E: the secret prompt with a 20-line command ───
const key = readFileSync(`${D}/data/.api-key`, 'utf8').trim();
// (The seed's own secret, not a real one.)
const run = lines(20, (i) => i === 1 ? 'set -e' : `scp dist/lane-${i - 1}.json deploy@tides.example.com:/srv/market/lanes/lane-${i - 1}.json`);
// (Waits for the answer; it is never given, the server ends it when it stops.)
fetch(S + '/api/mcp/call', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': key }, body: JSON.stringify({ tool: 'secret_run', args: { name: 'DEPLOY_SSH_KEY', envName: 'TOKEN', command: run, reason: 'Publish every lane to the server', alias: 'harbour' } }) }).catch(() => {});
await until('the request', (s) => (s.areas?.ops?.vault?.asks || []).length > 0, 8000);
await sleep(800);
await picture('secret-request-20-lines');
await ui('ops:vault-deny', 'DEPLOY_SSH_KEY');
await sleep(500);

// ─── F: Cru's typing box, one line and four ───
await act('cru');
await until('Cru open', (s) => s.areas?.desktop?.cru?.open, 6000);
await act('cru-keyboard', 'true');
await sleep(500);
await act('cru-input', 'Is the night market open tonight?');
await picture('cru-input-one');
await act('cru-input', 'Is the night market open tonight?\nAnd the late noodles?\nWhich stalls close after midnight?\nIs there room for a car?');
await picture('cru-input-four');
await act('cru-input', '');
await act('cru');
await sleep(500);

// ─── D: the kid screen ───
await act('kid-device');
await act('kid-state', JSON.stringify({ ok: true, on: true, since: Date.now() - 12 * 60000, extraMinutes: 0, playing: '', paused: false, asks: [], pinSet: true, screen: { page: (await state()).page || '', device: 'farhan-RP-15', kind: 'pc' } }));
await until('the kid screen', (s) => s.areas?.desktop?.kid?.on, 8000);
await d.send({ cmd: 'resize', w: 1280, h: 800 });
await sleep(900);
await picture('kid-screen');
await act('kid-state', '{"on":false}');
await until('kid mode over', (s) => !s.areas?.desktop?.kid?.on, 5000);

// ─── D (F19): the parent's card while kid mode runs on another PC: a second PC client on the server's
// socket (used last: it says something), kid mode started from the phone; this one shows the card, where first. ───
{
  const { WebSocket } = createRequire(import.meta.url)('ws');
  const studio = new WebSocket(`ws://127.0.0.1:${SP}/ws?token=${seed.token}&client=desktop/1.21.11&page=pg-studio&device=Studio%20PC`);
  await new Promise((ok, no) => { studio.once('open', ok); studio.once('error', no); });
  studio.send(JSON.stringify({ type: 'hello' }));
  await api('POST', '/api/voice/kid/pin', { pin: '2468' });
  const k = await api('POST', '/api/voice/kid/start', { by: 'settings' }, { 'x-crundi-client': 'android/1.21.11' });
  if (k.screen?.page !== 'pg-studio') console.log('(kid mode went elsewhere:', JSON.stringify(k.screen), ')');
  await until('the card says where, first', (s) => /^On the PC, Studio PC \u00b7 /.test(s.kidCard?.line || ''), 8000);
  await sleep(600);
  await picture('kid-card-other-pc');
  await api('POST', '/api/voice/kid/end', {});
  studio.close();
}

try { app.kill(); } catch { /* gone */ }
d.close();
process.exit(0);
