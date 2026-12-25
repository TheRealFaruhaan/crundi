#!/usr/bin/env node
/**
 * test-chat-pc-waiting.mjs — waitingOn 'pc' (docs/build/redesign-3.md, 2.4):
 * a chat on a PC that only someone at that PC can move on. Every prompt such
 * a chat asks comes over stream-json and is answered in Crundi, so the one
 * wait only the PC can end is Claude Code there not being signed in (each
 * turn answered with error authentication_failed, "Not logged in · Please run
 * /login", as 2.1.347 does). With a stand-in claude launched as a PC's:
 *   - a turn answered that way: waitingOn { kind: 'pc', words: 'Waiting for
 *     you on your PC', target: { pc } }, with a meta event;
 *   - the same answer on a chat on this server: no 'pc' wait;
 *   - a turn that does not fail clears it.
 * The stand-in is a POSIX script: skipped on Windows, and said.
 *
 * Run: node scripts/test-chat-pc-waiting.mjs
 */

import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';

const tmp = mkdtempSync(join(tmpdir(), 'crundi-pcwait-'));
writeFileSync(join(tmp, 'env'), '');
process.env.DATA_DIR = join(tmp, 'data');
process.env.DOTENV_PATH = join(tmp, 'env');
mkdirSync(process.env.DATA_DIR, { recursive: true });
process.env.PROJECTS_DIR = join(tmp, 'projects');
mkdirSync(join(tmp, 'projects', 'proj'), { recursive: true });
process.env.HOME = process.env.USERPROFILE = join(tmp, 'home');
mkdirSync(join(tmp, 'home'), { recursive: true });
for (const k of ['CRUNDI_API_URL', 'CRUNDI_API_KEY', 'CRUNDI_UI_SESSION', 'CRUNDI_CHAT_ID', 'CRUNDI_TERMINAL_ID', 'CRUNDI_PROJECT', 'CRUNDI_DEV', 'IS_SANDBOX']) delete process.env[k];
process.on('exit', () => { try { rmSync(tmp, { recursive: true, force: true }); } catch { /* leave it */ } });

let failed = 0;
const ok = (c, l, d) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (c || d === undefined ? '' : ' -> ' + d)); if (!c) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(20); } return null; };

if (process.platform === 'win32') {
  console.log('SKIP  the PC wait against the stand-in claude: it is a POSIX script. NOT verified on Windows.');
} else {
  const { installFakeClaude } = await import('./fake-claude.mjs');
  installFakeClaude(tmp, join(tmp, 'home'));
  const { createClaudeUiSessions } = await import('../src/claude-ui.js');
  const procs = [];
  // A PC's chat, run here: the stand-in started the way the worker would.
  const launchRemote = async (where, { args, cwd, env }) => {
    const p = spawn('claude', args, { cwd, env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
    procs.push(p);
    return p;
  };
  const ui = createClaudeUiSessions({ launchRemote, remoteStatus: () => ({ online: true, name: 'Studio PC' }) });

  const c = await ui.create('proj', { title: 'On the PC', sessionMode: 'new', where: 'worker:studio' });
  ok(c.ok, 'a chat on a PC starts (the stand-in, launched as the PC would)', JSON.stringify(c));
  const metas = [];
  ui.on(c.id, (ev) => { if (ev.type === 'meta' && 'waitingOn' in ev) metas.push(ev.waitingOn); });
  await until(() => ui.meta(c.id).state === 'idle');
  ui.sendMessage(c.id, 'NOLOGIN hello');
  const w = await until(() => ui.history(c.id).waitingOn);
  ok(w && w.kind === 'pc' && w.words === 'Waiting for you on your PC' && w.target && w.target.pc === 'studio', 'not signed in on the PC: waiting on you there, the PC as target', JSON.stringify(w));
  ok(metas.some((m) => m && m.kind === 'pc'), 'a meta event says so');
  ok(ui.list('proj').find((x) => x.id === c.id)?.waitingOn?.kind === 'pc', 'the chat list carries it');
  ui.sendMessage(c.id, 'hello again');
  const cleared = await until(() => metas.length && metas.at(-1) === null && !ui.history(c.id).waitingOn);
  ok(cleared, 'a turn that did not fail clears it');

  const h = await ui.create('proj', { title: 'Here', sessionMode: 'new' });
  await until(() => ui.meta(h.id).state === 'idle');
  ui.sendMessage(h.id, 'NOLOGIN hello');
  await until(() => ui.history(h.id).messages.some((m) => /Not logged in/.test(m.text || '')));
  await sleep(100);
  ok(!(ui.history(h.id).waitingOn && ui.history(h.id).waitingOn.kind === 'pc'), 'on this server the same answer is no PC wait');

  for (const id of [c.id, h.id]) { try { ui.close(id); } catch { /* gone */ } }
  for (const p of procs) { try { p.kill(); } catch { /* gone */ } }
}

console.log(failed ? `\n${failed} FAILED` : '\nAll passed.');
process.exit(failed ? 1 : 0);
