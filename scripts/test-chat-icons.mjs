#!/usr/bin/env node
/**
 * test-chat-icons.mjs — a chat's icon (docs/build/redesign-3.md, 1.2, 2.5 and
 * O8; capability 'chat-icons'):
 *   - the picker's 40 ids; set, clear, an unknown name or a colour refused;
 *   - kept by chat id in <dataDir>/chat-icons.json: a restart (a new store
 *     over the same folder) keeps it; Claude's automatic rename never
 *     touches it;
 *   - on a live chat: in the snapshot, meta() and a meta event, and the chat
 *     list; on a terminal: in its list; a new chat picking the conversation
 *     up again takes it;
 *   - the routes (a collaborator on their own chat only), the SSE state's
 *     parked panes and the resumable rows (source);
 *   - the clients' list, once it is filled in, is the same.
 * The live part needs the stand-in claude (a POSIX script): skipped on Windows, and said.
 *
 * Run: node scripts/test-chat-icons.mjs
 */

import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'crundi-icons-'));
writeFileSync(join(tmp, 'env'), '');
process.env.DATA_DIR = join(tmp, 'data');
process.env.DOTENV_PATH = join(tmp, 'env');
mkdirSync(process.env.DATA_DIR, { recursive: true });
process.env.PROJECTS_DIR = join(tmp, 'projects');
mkdirSync(join(tmp, 'projects', 'proj'), { recursive: true });
process.env.HOME = process.env.USERPROFILE = join(tmp, 'home');
mkdirSync(join(tmp, 'home'), { recursive: true });
for (const k of ['CRUNDI_API_URL', 'CRUNDI_API_KEY', 'CRUNDI_UI_SESSION', 'CRUNDI_CHAT_ID', 'CRUNDI_TERMINAL_ID', 'CRUNDI_PROJECT', 'CRUNDI_DEV']) delete process.env[k];
process.on('exit', () => { try { rmSync(tmp, { recursive: true, force: true }); } catch { /* leave it */ } });

let failed = 0;
const ok = (c, l, d) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (c || d === undefined ? '' : ' -> ' + d)); if (!c) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(20); } return null; };
const read = (...p) => readFileSync(join(root, ...p), 'utf8').replace(/\r\n/g, '\n');

const T = await import('../src/chat-title.js');
ok(T.CHAT_ICON_IDS.length === 40 && new Set(T.CHAT_ICON_IDS).size === 40, 'the picker: 40 ids, none twice');
ok(T.CHAT_ICON_GROUPS.work.length === 16 && T.CHAT_ICON_GROUPS.topics.length === 16 && T.CHAT_ICON_GROUPS.status.length === 8, 'the picker: Work 16, Topics 16, Status 8');
ok(JSON.stringify(T.cleanChatIcon({ name: 'rocket' })) === '{"ok":true,"icon":{"name":"rocket","color":""}}', 'clean: a known name');
ok(T.cleanChatIcon({ name: '' }).icon === null && T.cleanChatIcon({}).icon === null, 'clean: no name clears');
ok(!T.cleanChatIcon({ name: 'unicorn' }).ok, 'clean: an unknown name is refused');
ok(!T.cleanChatIcon({ name: 'rocket', color: '#8b8ef5' }).ok && T.CHAT_ICON_COLORS.length === 0, 'clean: no colour choice (O8), so a colour is refused');

// The store.
{
  const dir = join(tmp, 'store');
  const s = T.chatIconStore(dir, { fresh: true });
  let told = 0;
  s.onChange(() => { told++; });
  ok(s.get('abc') === null, 'store: nothing set');
  ok(s.set('abc', { name: 'bug', color: '' }) === true && told === 1, 'store: set, told');
  ok(s.set('abc', { name: 'bug', color: '' }) === false && told === 1, 'store: the same again changes nothing');
  ok(JSON.stringify(T.chatIconStore(dir, { fresh: true }).get('abc')) === '{"name":"bug","color":""}', 'store: a restart (a new store on the folder) keeps it');
  if (process.platform !== 'win32') ok((statSync(join(dir, 'chat-icons.json')).mode & 0o777) === 0o600, 'store: the file is 0600');
  const s2 = T.chatIconStore(dir);
  ok(s2.carry('abc', 'def') === true && s2.get('def').name === 'bug', 'store: carry to a chat that picks the conversation up');
  s2.set('ghi', { name: 'star', color: '' });
  ok(s2.carry('abc', 'ghi') === false && s2.get('ghi').name === 'star', 'store: carry never replaces an icon of its own');
  ok(s2.set('abc', null) === true && s2.get('abc') === null, 'store: clear');
}

if (process.platform === 'win32') {
  console.log('SKIP  icons on live chats and terminals: the stand-in claude is a POSIX script. NOT verified on Windows.');
} else {
  const { installFakeClaude } = await import('./fake-claude.mjs');
  installFakeClaude(tmp, join(tmp, 'home'));
  const { createClaudeUiSessions } = await import('../src/claude-ui.js');
  const { createClaudeTerminals } = await import('../src/claude-terminals.js');
  const ui = createClaudeUiSessions({});
  const c = await ui.create('proj', { title: 'Chat', sessionMode: 'new' });
  await until(() => ui.meta(c.id) && ui.meta(c.id).state === 'idle');
  const metas = [];
  ui.on(c.id, (ev) => { if (ev.type === 'meta' && 'icon' in ev) metas.push(ev.icon); });
  ok(!('icon' in ui.meta(c.id)) && !('icon' in ui.list().find((x) => x.id === c.id)), 'chat: no icon field when none (an older client sees nothing new)');
  let r = ui.setIcon(c.id, { name: 'rocket' });
  ok(r.ok && r.icon.name === 'rocket', 'chat: set', JSON.stringify(r));
  ok(ui.history(c.id).icon.name === 'rocket' && ui.meta(c.id).icon.name === 'rocket' && ui.list().find((x) => x.id === c.id).icon.name === 'rocket', 'chat: in the snapshot, meta() and the list');
  ok(metas.length === 1 && metas[0].name === 'rocket', 'chat: a meta event with it');
  r = ui.setIcon(c.id, { name: 'unicorn' });
  ok(!r.ok && r.status === 400, 'chat: an unknown name is refused (400)');
  ok(ui.rename(c.id, 'Auto title', { auto: true }).ok !== false && ui.meta(c.id).icon.name === 'rocket', 'chat: Claude\'s automatic rename keeps the icon');
  ok(JSON.stringify(T.chatIconStore(process.env.DATA_DIR, { fresh: true }).get(c.id)) === '{"name":"rocket","color":""}', 'chat: written down by chat id (a restart keeps it)');
  // A new chat picking the conversation up again from the chooser.
  ui.sendMessage(c.id, 'hello');
  await until(() => ui.meta(c.id).sessionId);
  const uuid = ui.meta(c.id).sessionId;
  ui.close(c.id);
  await sleep(100);
  const c2 = await ui.create('proj', { title: 'Chat', sessionMode: 'resume', resumeId: uuid });
  ok(c2.ok && c2.id !== c.id && ui.meta(c2.id).icon && ui.meta(c2.id).icon.name === 'rocket', 'resume: a new chat on the conversation takes its icon', JSON.stringify(ui.meta(c2.id) && ui.meta(c2.id).icon));
  r = ui.setIcon(c2.id, { name: '' });
  ok(r.ok && r.icon === null && !('icon' in ui.meta(c2.id)), 'chat: cleared');
  ui.closeAll();
  // A terminal.
  const terms = createClaudeTerminals({});
  const t = await terms.create('proj', { title: 'Term', sessionMode: 'new' });
  r = terms.setIcon(t.id, { name: 'terminal' });
  ok(r.ok && terms.list().find((x) => x.id === t.id).icon.name === 'terminal', 'terminal: set, in its list (the SSE state)');
  ok(!terms.setIcon(t.id, { name: 'nope' }).ok, 'terminal: an unknown name is refused');
  terms.closeAll();
  await sleep(150);
}

{
  const web = read('src', 'webapp.js');
  ok(/\/\^\\\/api\\\/terminals\\\/\(\[\^\/\]\+\)\\\/\(close\|resize\|rename\|auto-title\|icon\)\$\//.test(web), 'route: POST /api/terminals/<id>/icon');
  ok(/\|autocompact\|icon\|history\|/.test(web), 'route: POST /api/ui-sessions/<id>/icon');
  ok(/if \(!sess \|\| !sess\.collaborator \|\| sess\.collaborator\.key !== principal\.collabKey\) return json\(res, \{ ok: false, error: 'Only the owner can change this' \}, 403\);/.test(web), 'route: a collaborator only on their own chat (403 otherwise)');
  ok(/\.\.\.panes\.listParked\(\)\.map\(\(p\) => \{ const i = chatIconStore\(config\.dataDir\)\.get\(p\.id\); return i \? \{ \.\.\.p, icon: i \} : p; \}\)/.test(web), 'state: parked panes carry their icon');
  ok(/inUse: claimed\.has\(x\.id\), \.\.\.iconOfRow\(x\.id\)/.test(web), 'resumable: each row carries the icon of the chat that last had it');
  ok(/'chat-icons',/.test(read('src', 'client-version.js')), 'capability: chat-icons');
  // The clients' list (X fills it in): once it is there, it is the server's.
  const client = read('app', 'vendor', 'crundi-chat-icons.js');
  const m = client.match(/CHAT_ICONS\s*=\s*(\[[^\]]*\]|\{[^]*?\n\s*\})/);
  if (!m) console.log('SKIP  the clients\' CHAT_ICONS: not filled in yet (X)');
  else {
    const ids = [...m[1].matchAll(/'([a-z-]+)'/g)].map((x) => x[1]).filter((x) => !['work', 'topics', 'status'].includes(x));
    ok(T.CHAT_ICON_IDS.every((id) => ids.includes(id)), 'the clients\' CHAT_ICONS holds every id the server takes');
  }
}

console.log(failed ? `\n${failed} FAILED` : '\nAll passed.');
process.exit(failed ? 1 : 0);
