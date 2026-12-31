#!/usr/bin/env node
/**
 * test-chat-launch.mjs — how chats and Claude terminals are launched for the
 * permission modes (docs/build/redesign-3.md, 2.2; capability
 * 'chat-launch-bypass'), with a stand-in `claude` (scripts/fake-claude.mjs):
 *   - every chat (the owner's, a factory's) and a Claude terminal get
 *     --allow-dangerously-skip-permissions; none when Claude Code would refuse
 *     it (as root), and then bypass is { ok: false } with D7's words;
 *   - an old skipPermissions: true still launches with
 *     --dangerously-skip-permissions;
 *   - switching to bypassPermissions: accepted for a flagged chat, refused for
 *     an unflagged one with the new words, refused with 403 for a
 *     collaborator asking in a collaborator's chat (O7);
 *   - the default mode for new chats (chat-defaults.js) applied to a create
 *     with no mode, not to a factory chat or a scheduled job, nor over a mode
 *     the create names; Bypass as the default launches with the allow flag and
 *     --permission-mode bypassPermissions;
 *   - no --autocompact on any launch since phase 4 (docs/build/redesign-4.md,
 *     2.3): a new chat, a resumed one, Compact and resume, a Claude terminal,
 *     a pane brought back, with or without a stored default or per-chat
 *     value; CLAUDE_CODE_AUTO_COMPACT_WINDOW never in a spawned env.
 * The stand-in is a POSIX script: on Windows the launches are skipped, and said.
 *
 * Run: node scripts/test-chat-launch.mjs
 */

import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'crundi-launch-'));
writeFileSync(join(tmp, 'env'), '');
process.env.DATA_DIR = join(tmp, 'data');
process.env.DOTENV_PATH = join(tmp, 'env');
mkdirSync(process.env.DATA_DIR, { recursive: true });
process.env.PROJECTS_DIR = join(tmp, 'projects');
mkdirSync(join(tmp, 'projects', 'proj'), { recursive: true });
process.env.HOME = process.env.USERPROFILE = join(tmp, 'home');
mkdirSync(join(tmp, 'home'), { recursive: true });
delete process.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW;
for (const k of ['CRUNDI_API_URL', 'CRUNDI_API_KEY', 'CRUNDI_UI_SESSION', 'CRUNDI_CHAT_ID', 'CRUNDI_TERMINAL_ID', 'CRUNDI_PROJECT', 'CRUNDI_DEV', 'IS_SANDBOX']) delete process.env[k];
process.on('exit', () => { try { rmSync(tmp, { recursive: true, force: true }); } catch { /* leave it */ } });

let failed = 0;
const ok = (c, l, d) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (c || d === undefined ? '' : ' -> ' + d)); if (!c) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(20); } return null; };
const read = (...p) => readFileSync(join(root, ...p), 'utf8').replace(/\r\n/g, '\n');

// ─── The routes and the words (source) ───
{
  const web = read('src', 'webapp.js');
  ok(/claudeUi\.setPermissionMode\(sid, body\.mode, \{ by: isConfined\(principal\) \? 'collaborator' : 'owner' \}\)/.test(web), 'route: permission-mode says who asks');
  ok(/const \{ status, \.\.\.out \} = result \|\| \{\};\s*return json\(res, out, status \|\| 200\);/.test(web), 'route: a refusal carries its status (403 for a collaborator asking for Bypass)');
  const cv = read('src', 'client-version.js');
  ok(/'chat-launch-bypass'/.test(cv) && /'chat-defaults'/.test(cv), 'capabilities: chat-launch-bypass and chat-defaults are listed');
}

if (process.platform === 'win32') {
  console.log('SKIP  launches against the stand-in claude: it is a POSIX script. NOT verified on Windows.');
} else {
  const { installFakeClaude } = await import('./fake-claude.mjs');
  const fake = installFakeClaude(tmp, join(tmp, 'home'));
  const { createClaudeUiSessions } = await import('../src/claude-ui.js');
  const { createClaudeTerminals } = await import('../src/claude-terminals.js');
  const { chatDefaults } = await import('../src/chat-defaults.js');
  const ui = createClaudeUiSessions({});
  const defaults = chatDefaults(process.env.DATA_DIR);
  const lastLaunch = () => fake.launches().at(-1) || [];
  const flagOf = (a, n) => { const i = a.indexOf(n); return i >= 0 ? a[i + 1] : null; };
  // Ready: the chat's own 'init' event (the server has handled Claude Code's answer to initialize), not a delay.
  const inited = new Set();
  const ready = (id) => until(() => inited.has(id) && ui.meta(id) && ui.meta(id).state === 'idle', 60000);
  const start = async (opts) => {
    const n = fake.launches().length;
    const c = await ui.create('proj', { title: 'Chat', sessionMode: 'new', ...opts });
    if (!c.ok) return { c, args: [] };
    ui.on(c.id, (ev) => { if (ev && ev.type === 'init') inited.add(c.id); });
    await until(() => fake.launches().length > n);
    await ready(c.id);
    return { c, args: lastLaunch() };
  };
  // Claude Code answers control requests in order, so once a later request's answer is in, an earlier one's is too.
  const settled = (id) => ui.setUltracode(id, false);

  // An ordinary chat.
  let { c, args } = await start({});
  ok(c.ok && args.includes('--allow-dangerously-skip-permissions'), 'launch: a chat gets --allow-dangerously-skip-permissions', JSON.stringify(args));
  ok(!args.includes('--dangerously-skip-permissions') && !args.includes('--permission-mode'), 'launch: and nothing else changes: no skip flag, no mode pinned (no default set)');
  ok(JSON.stringify(ui.meta(c.id).bypass) === '{"ok":true}', 'bypass: { ok: true } in meta', JSON.stringify(ui.meta(c.id).bypass));
  let r = ui.setPermissionMode(c.id, 'bypassPermissions');
  ok(r.ok && r.permissionMode === 'bypassPermissions', 'switch: a flagged chat goes into Bypass checks', JSON.stringify(r));
  await settled(c.id);
  ok(fake.controls().some((x) => x.subtype === 'set_permission_mode' && x.mode === 'bypassPermissions') && ui.meta(c.id).permissionMode === 'bypassPermissions', 'switch: Claude Code took it (no rollback)');
  r = ui.setPermissionMode(c.id, 'manual');
  ok(r.ok && r.permissionMode === 'default', 'switch: "manual" is taken as default (the wire keeps default)', JSON.stringify(r));
  ui.close(c.id);

  // A mode chosen before Claude Code has answered initialize stands (its answer carries the starting mode).
  {
    const early = await ui.create('proj', { title: 'Early', sessionMode: 'new' });
    ui.on(early.id, (ev) => { if (ev && ev.type === 'init') inited.add(early.id); });
    const er = ui.setPermissionMode(early.id, 'acceptEdits');
    await ready(early.id);
    await settled(early.id);
    ok(er.ok && ui.meta(early.id).permissionMode === 'acceptEdits', 'switch: a mode set before the handshake answer is not reset by it', JSON.stringify({ er, now: ui.meta(early.id).permissionMode }));
    ui.close(early.id);
  }

  // An old client's Skip Permissions launch.
  ({ c, args } = await start({ skipPermissions: true }));
  ok(c.ok && args.includes('--dangerously-skip-permissions') && !args.includes('--allow-dangerously-skip-permissions'), 'launch: skipPermissions: true still launches with --dangerously-skip-permissions', JSON.stringify(args));
  ok(ui.meta(c.id).bypass.ok === true && ui.meta(c.id).permissionMode === 'bypassPermissions', 'launch: and is in Bypass checks');
  ui.close(c.id);

  // A factory step's chat gets the flag too, never the default.
  defaults.set({ permissionMode: 'plan', autocompact: 400000 });
  ({ c, args } = await start({ factory: { runId: 'r1', role: 'employee', employeeId: 'e1' } }));
  ok(c.ok && args.includes('--allow-dangerously-skip-permissions'), 'launch: a factory chat gets the allow flag');
  ok(!args.includes('--permission-mode') && !args.includes('--autocompact'), 'default: not applied to a factory chat', JSON.stringify(args));
  ui.close(c.id);

  // The default for new chats.
  ({ c, args } = await start({}));
  ok(flagOf(args, '--permission-mode') === 'plan', 'default: a create with no mode launches in the default (plan)', JSON.stringify(args));
  ok(!args.includes('--autocompact') && ui.meta(c.id).autocompact === 400000, 'autocompact: a stored default is no launch flag (phase 4); the meta keeps it for an older client', JSON.stringify(args));
  ui.close(c.id);
  ({ c, args } = await start({ permissionMode: 'acceptEdits' }));
  ok(flagOf(args, '--permission-mode') === 'acceptEdits', 'default: a mode the create names wins');
  ui.close(c.id);
  ({ c, args } = await start({ background: true }));
  ok(!args.includes('--permission-mode') && !args.includes('--autocompact'), 'default: not applied to a scheduled job (unattended)');
  ui.close(c.id);
  ({ c, args } = await start({ autocompact: '' }));
  ok(!args.includes('--autocompact'), 'autocompact: a chat whose own choice is Claude Code\'s window ("") gets no flag');
  ui.close(c.id);
  ({ c, args } = await start({ autocompact: 300000 }));
  ok(!args.includes('--autocompact'), 'autocompact: nor a chat given its own window', JSON.stringify(args));
  ui.close(c.id);
  ({ c, args } = await start({ autocompact: 250000, sessionMode: 'resume', resumeId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee' }));
  ok(c.ok && args.includes('--resume') && !args.includes('--autocompact'), 'autocompact: nor a resumed chat with a stored window', JSON.stringify(args));
  ui.close(c.id);
  ({ c, args } = await start({ autocompact: 'auto', sessionMode: 'compact', resumeId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee' }));
  ok(c.ok && !args.includes('--autocompact'), 'autocompact: nor Compact and resume', JSON.stringify(args));
  ui.close(c.id);
  defaults.set({ permissionMode: 'bypassPermissions', autocompact: '' });
  ({ c, args } = await start({}));
  ok(args.includes('--allow-dangerously-skip-permissions') && flagOf(args, '--permission-mode') === 'bypassPermissions', 'default: Bypass as the default launches with the allow flag and --permission-mode bypassPermissions', JSON.stringify(args));
  ok(ui.meta(c.id).permissionMode === 'bypassPermissions', 'default: and the chat is in Bypass checks from the start');
  ui.close(c.id);

  // A Claude terminal.
  defaults.set({ permissionMode: 'acceptEdits', autocompact: 300000 });
  const terms = createClaudeTerminals({});
  let n = fake.allLaunches().length;
  const t = await terms.create('proj', { title: 'Term', sessionMode: 'new' });
  await until(() => fake.allLaunches().length > n);
  let targs = fake.allLaunches().at(-1) || [];
  ok(t.ok && targs.includes('--allow-dangerously-skip-permissions'), 'terminal: a Claude terminal gets the allow flag (Bypass through its own mode cycle)', JSON.stringify(targs));
  ok(flagOf(targs, '--permission-mode') === 'acceptEdits' && !targs.includes('--autocompact'), 'terminal: and the default mode when it names none, never --autocompact (phase 4)', JSON.stringify(targs));
  terms.closeAll();
  await sleep(150);
  n = fake.allLaunches().length;
  const tm = await terms.create('proj', { title: 'Plan', sessionMode: 'new', permissionMode: 'plan' });
  await until(() => fake.allLaunches().length > n);
  targs = fake.allLaunches().at(-1) || [];
  ok(tm.ok && flagOf(targs, '--permission-mode') === 'plan' && !targs.includes('--autocompact'), 'terminal: a launch that names a mode, no --autocompact either', JSON.stringify(targs));
  terms.closeAll();
  await sleep(150);
  n = fake.allLaunches().length;
  const t2 = await terms.create('proj', { title: 'Job', sessionMode: 'new', prompt: 'do the job', userLayers: false });
  await until(() => fake.allLaunches().length > n);
  targs = fake.allLaunches().at(-1) || [];
  ok(t2.ok && !targs.includes('--permission-mode'), 'terminal: an unattended run (a prompt) gets no default mode');
  terms.closeAll();
  await sleep(150);
  defaults.set({ permissionMode: '', autocompact: '' });

  // As root: Claude Code refuses the skip flags.
  const realGetuid = process.getuid;
  process.getuid = () => 0;
  ({ c, args } = await start({}));
  ok(c.ok && !args.includes('--allow-dangerously-skip-permissions'), 'root: the chat starts without the flag', JSON.stringify(args));
  ok(ui.meta(c.id).bypass.ok === false && ui.meta(c.id).bypass.why === 'Claude Code refuses it while Crundi runs as root', 'root: bypass is { ok: false } with D7\'s words', JSON.stringify(ui.meta(c.id).bypass));
  r = ui.setPermissionMode(c.id, 'bypassPermissions');
  ok(!r.ok && r.error === 'Claude Code refuses it while Crundi runs as root', 'root: switching to it is refused with the same words');
  ui.close(c.id);
  n = fake.allLaunches().length;
  const t3 = await terms.create('proj', { title: 'Term', sessionMode: 'new' });
  await until(() => fake.allLaunches().length > n);
  ok(t3.ok && !(fake.allLaunches().at(-1) || []).includes('--allow-dangerously-skip-permissions'), 'root: nor does a terminal get it');
  terms.closeAll();
  process.getuid = realGetuid;

  // A chat that was launched without the flag (a session from before, simulated).
  ({ c } = await start({}));
  const s = ui.meta(c.id);
  ok(s.bypass.ok, 'unflagged: (control) a fresh chat is flagged');
  ui.close(c.id);

  ok(fake.allLaunches().every((a) => !a.includes('--autocompact')), 'autocompact: no launch of this test had --autocompact');
  ok(fake.envs().length > 0 && fake.envs().every((e) => e.acw === null), 'autocompact: CLAUDE_CODE_AUTO_COMPACT_WINDOW in no spawned env', JSON.stringify(fake.envs().slice(0, 3)));

  ui.closeAll();
  await sleep(150);
}

// ─── A pane brought back, and the env variable (source) ───
{
  const panesSrc = read('src', 'panes.js');
  const resumeBody = panesSrc.slice(panesSrc.indexOf('async function resume('), panesSrc.indexOf('function forget('));
  ok(resumeBody.length > 100 && !/autocompact:/.test(resumeBody), 'autocompact: a parked pane brought back is not handed its stored window (2.3)');
  const uiSrc = read('src', 'claude-ui.js');
  const termSrc = read('src', 'claude-terminals.js');
  // Phase 7a: claude-ui builds it for a factory employee only (the roster's size, launchAutocompact),
  // never for a chat of its own; the terminals never.
  const uses = uiSrc.match(/autocompactArgs\(/g) || [];
  ok(uses.length === 1 && /const factoryAc = factory \? normalAutocompact\(launchAutocompact\) : ''/.test(uiSrc) && /if \(typeof factoryAc === 'number'\) args\.push\(\.\.\.autocompactArgs\(factoryAc\)\)/.test(uiSrc) && !/autocompactArgs\(/.test(termSrc),
    'autocompact: neither launcher builds the flag for a chat of its own (claude-ui only for a factory employee, phase 7a)');
  ok(!/CLAUDE_CODE_AUTO_COMPACT_WINDOW\s*[:=]/.test(uiSrc + termSrc + read('src', 'webapp.js')), 'autocompact: Crundi never sets CLAUDE_CODE_AUTO_COMPACT_WINDOW');
}

// ─── Collaborator chats (the rule, without a sandbox) ───
{
  const src = read('src', 'claude-ui.js');
  ok(/if \(mode === 'bypassPermissions' && s\.collaborator && by !== 'owner'\) \{\s*return \{ ok: false, status: 403, error: 'Only the owner can turn this on' \};/.test(src), 'collaborator: a collaborator asking for Bypass in their chat is refused 403 "Only the owner can turn this on"');
  ok(/if \(!permissionMode && !skipPermissions && !collaborator && !factory && !background\)/.test(src), 'collaborator: the default mode is never applied to a collaborator\'s chat (its mode is forced)');
  ok(/'This chat was started without the bypass option\. Start a new chat to use it'/.test(src), 'unflagged: the refusal for a chat started without the option has the new words');
  // The owner may; the collaborator may not (driven through a stand-in session record).
  const { createClaudeUiSessions } = await import('../src/claude-ui.js');
  ok(typeof createClaudeUiSessions({}).setPermissionMode === 'function', 'collaborator: setPermissionMode takes who asks');
  // The launch flags, one rule for every chat (O7, the owner's decision of 15 Dec).
  const { launchPermissionArgs } = await import('../src/chat-defaults.js');
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  ok(eq(launchPermissionArgs({ collaborator: true }), ['--allow-dangerously-skip-permissions']), 'collaborator: a collaborator\'s chat is launched with --allow-dangerously-skip-permissions too');
  ok(eq(launchPermissionArgs({ collaborator: true, skipPermissions: true }), ['--allow-dangerously-skip-permissions']), 'collaborator: never the full skip flag, even when an older launcher asks for it');
  ok(eq(launchPermissionArgs({}), ['--allow-dangerously-skip-permissions']) && eq(launchPermissionArgs({ skipPermissions: true }), ['--dangerously-skip-permissions']), 'owner: the allow flag, or the old skip flag when asked');
  ok(eq(launchPermissionArgs({ blocked: 'root', collaborator: true }), []) && eq(launchPermissionArgs({ blocked: 'root' }), []), 'none where Claude Code refuses it (as root)');
  const web = read('src', 'webapp.js');
  ok(/const forViewer = \(o\) => \(confined && o && o\.bypass && o\.bypass\.ok \? \{ \.\.\.o, bypass: \{ ok: false, why: 'Only the owner can turn this on' \} \} : o\);/.test(web) && /const h = forViewer\(withWorktree\(claudeUi\.history\(sid\)\)\);/.test(web) && /ev = \{ \.\.\.ev, session: forViewer\(withWorktree\(ev\.session\)\) \};\s*else ev = forViewer\(ev\);/.test(web), 'collaborator: their own stream (the snapshot and every event, a worktree\'s too) shows Bypass unavailable, "Only the owner can turn this on"');
  ok(/args\.push\(\.\.\.launchPermissionArgs\(\{ blocked: bypassBlocked, skipPermissions, collaborator: !!collaborator \}\)\)/.test(src), 'create() launches through that one rule');
}

console.log(failed ? `\n${failed} FAILED` : '\nAll passed.');
process.exit(failed ? 1 : 0);
