#!/usr/bin/env node
/**
 * test-claude-signin.mjs — signing in to Claude from a chat (src/claude-signin.js and claude-ui.js), against
 * a stand-in `claude` whose `auth login` answers as 2.1.358 does:
 *   - a turn that fails signed out shows the link and a question card; the chat reads needs-input;
 *   - an incomplete code asks again on the same link, a refused one gets a new link, both with the reason;
 *   - the right code signs in, and every waiting chat carries on by itself;
 *   - /login opens the card early and is never sent to Claude; Skip puts it away; a new link replaces both chats';
 *   - the code is nowhere in the chat, the stored history or the log;
 *   - not for a collaborator's, a factory's or a scheduled chat, nor with an API key set.
 * The stand-in is a POSIX script: skipped on Windows, and said.
 */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tmp = mkdtempSync(join(tmpdir(), 'crundi-signin-'));
writeFileSync(join(tmp, 'env'), '');
process.env.DATA_DIR = join(tmp, 'data');
process.env.DOTENV_PATH = join(tmp, 'env');
process.env.PROJECTS_DIR = join(tmp, 'projects');
for (const d of ['data', 'home', 'projects/proj', 'projects/two']) mkdirSync(join(tmp, d), { recursive: true });
process.env.HOME = process.env.USERPROFILE = join(tmp, 'home');
process.env.FAKE_LOGIN_FILE = join(tmp, 'signed-in');
for (const k of ['CRUNDI_API_URL', 'CRUNDI_API_KEY', 'CRUNDI_UI_SESSION', 'CRUNDI_CHAT_ID', 'CRUNDI_TERMINAL_ID', 'CRUNDI_PROJECT', 'CRUNDI_DEV', 'IS_SANDBOX',
  'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY']) delete process.env[k];
process.on('exit', () => { try { rmSync(tmp, { recursive: true, force: true }); } catch { /* leave it */ } });

let failed = 0;
const ok = (c, l, d) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (c || d === undefined ? '' : ' -> ' + JSON.stringify(d))); if (!c) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(20); } return null; };
const logged = [];
for (const k of ['log', 'warn', 'error']) { const was = console[k]; console[k] = (...a) => { logged.push(a.join(' ')); was(...a); }; }

if (process.platform === 'win32') {
  console.log('SKIP  signing in against the stand-in claude: it is a POSIX script. NOT verified on Windows.');
} else {
  const { installFakeClaude } = await import('./fake-claude.mjs');
  const fake = installFakeClaude(tmp, join(tmp, 'home'));
  const { createClaudeUiSessions } = await import('../src/claude-ui.js');
  const { signinApplies } = await import('../src/claude-signin.js');
  const ui = createClaudeUiSessions();
  const mk = async (alias, o = {}) => { const c = await ui.create(alias, { sessionMode: 'new', ...o }); await until(() => ui.meta(c.id)?.state === 'idle'); return c.id; };
  const msgs = (id) => ui.history(id).messages;
  const card = (id) => msgs(id).find((m) => m.kind === 'question' && m.status === 'pending');
  const link = (id) => (/\((https:\/\/claude\.ai\/[^)]+)\)/.exec(msgs(id).filter((m) => m.kind === 'assistant-text').at(-1)?.text || '') || [])[1];
  const answer = (id, text) => { const c = card(id); return ui.respond(id, { requestId: c.requestId, behavior: 'allow', updatedInput: { ...c.input, answers: { [c.input.questions[0].question]: text } } }); };
  const next = (id, was) => until(() => { const c = card(id); return c && c.id !== was.id ? c : null; });

  const a = await mk('proj'), b = await mk('two');
  ui.sendMessage(a, 'first job');
  const c1 = await until(() => card(a));
  ok(c1 && link(a) === 'https://claude.ai/oauth/authorize?try=1', 'signed out: the chat shows the link and a card', link(a));
  ok(ui.meta(a).state === 'needs-input' && ui.history(a).waitingOn?.kind === 'question', 'it waits for the person', ui.history(a).waitingOn);
  ui.sendMessage(b, 'second job');
  await until(() => card(b));
  ok(link(b) === link(a), 'a second chat shares the same sign-in');

  ok(answer(a, 'half').ok, 'a code is taken');
  const c2 = await next(a, c1);
  ok(c2 && link(a).endsWith('try=1') && msgs(a).some((m) => /including the #/.test(m.text || '')), 'an incomplete code: asked again on the same link, with the reason');
  answer(a, 'bad#code');
  const c3 = await next(a, c2);
  ok(c3 && link(a).endsWith('try=2') && msgs(a).some((m) => /^That code wasn't accepted/.test(m.text || '')), 'a refused code: a new link, with the reason', link(a));
  ok(await until(() => link(b) === link(a) && card(b)), 'the other chat gets the new link too', [link(a), link(b)]);

  answer(a, ' good#code ');
  const went = (id) => until(() => msgs(id).some((m) => m.kind === 'user' && /signed in again/.test(m.text)) && msgs(id).at(-1).kind === 'result' && !msgs(id).at(-1).isError && ui.meta(id).state === 'idle');
  ok(await went(a) && await went(b), 'the right code: both chats carry on by themselves', msgs(b).slice(-3));
  ok(!card(a) && !card(b) && !msgs(a).some((m) => /claude\.ai/.test(m.text || '')), 'no card and no used link is left');

  const before = fake.wire().length;
  ok(ui.sendMessage(a, '/login').command === 'login' && await until(() => card(a)), '/login opens the card while signed in');
  ok(fake.wire().slice(before).every((m) => !JSON.stringify(m).includes('/login')), 'and is not sent to Claude');
  ui.sendMessage(b, '/login'); await until(() => card(b));
  const wasA = card(a), wasB = card(b), old = link(a);
  answer(a, 'Get a new link');
  ok(await next(a, wasA) && await next(b, wasB) && link(a) !== old && link(a) === link(b), 'Get a new link replaces it in every chat');
  ui.respond(a, { requestId: card(a).requestId, behavior: 'deny' });
  ok(!card(a) && ui.meta(a).state === 'idle' && card(b), 'Skip puts it away here only');
  const users = msgs(b).filter((m) => m.kind === 'user').length;
  const wB = card(b), sent = fake.wire().length;
  ui.sendMessage(b, 'pastedcode123#wrongstate456');
  ok(await next(b, wB) && fake.wire().length === sent && !JSON.stringify(msgs(b)).includes('pastedcode123'), 'a code pasted into the message box goes to the sign-in, not to Claude');
  answer(b, 'good#code');
  ok(await until(() => !card(b) && msgs(b).some((m) => m.text === 'Signed in to Claude.')) && (await sleep(200), msgs(b).filter((m) => m.kind === 'user').length === users), 'signed in from /login: no message is sent, no turn had failed');

  // Signed in some other way (a terminal) while the card is up.
  rmSync(process.env.FAKE_LOGIN_FILE);
  ui.sendMessage(a, 'third job'); await until(() => card(a));
  writeFileSync(process.env.FAKE_LOGIN_FILE, 'in');
  ui.sendMessage(a, 'again');
  ok(await until(() => !card(a) && ui.meta(a).state === 'idle' && msgs(a).some((m) => m.kind === 'result' && !m.isError)), 'a turn that works closes the card');

  rmSync(process.env.FAKE_LOGIN_FILE);
  const bg = await mk('proj', { background: true });
  ui.sendMessage(bg, 'nightly'); await until(() => msgs(bg).some((m) => m.kind === 'result')); await sleep(300);
  ok(!card(bg), 'a scheduled job gets no card');
  ok(!signinApplies({ ANTHROPIC_API_KEY: 'x' }) && signinApplies({}), 'nor any chat when an API key signs Claude in');

  // The chat ends with the card up: it must not come back as a question whose answer is sent as a message.
  ui.sendMessage(b, 'fourth job'); await until(() => card(b));
  ui.endProcess(b);
  ok(await until(() => !card(b)) && !msgs(b).some((m) => m.kind === 'question' && ['pending', 'cancelled', 'unanswered'].includes(m.status)), 'its process ended: the card is closed, not left to answer as a message');
  for (const id of [a, b, bg]) ui.close(id);
  await sleep(200);

  const files = []; (function walk(d) { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else files.push(readFileSync(p, 'utf8')); } })(process.env.DATA_DIR);
  const all = files.join('\n');
  ok(files.length > 0 && !/good#code|bad#code|pastedcode123|claude\.ai\/oauth/.test(all + fake.wire().map((m) => JSON.stringify(m)).join('') + logged.join('\n')), 'the code and the link are in no file, no log, and were never sent to Claude');
}
console.log(failed ? `\n${failed} FAILED` : '\nAll passed.');
process.exit(failed ? 1 : 0);
