#!/usr/bin/env node
/**
 * test-collaborator-access.mjs — the boundary around an outside collaborator.
 *
 * Crundi was a single-owner tool. `validateToken` returned a boolean, and past
 * that one line every route was reachable: a shell, the filesystem above
 * project roots, secrets, the server log. Collaborators add a second trust
 * level to a codebase that had exactly one, which makes almost every failure
 * here a QUIET one — the feature still works, it just also works for someone
 * it should not.
 *
 * So this checks the shape of the boundary rather than the happy path:
 *
 *  - the policy is an ALLOWLIST. A route nobody thought about must be refused,
 *    because the alternative is that route 121 ships reachable and nothing
 *    fails loudly.
 *  - owners are untouched. If mayAccess ever starts consulting the list for
 *    them, the single-user install breaks in a hundred places at once.
 *  - the dangerous routes are refused TWICE — once by omission, once by name —
 *    so widening a pattern cannot quietly re-expose them.
 *  - the enforcement points that are easy to delete still exist: the gate, the
 *    project shadow, the absolute-path removal, the WebSocket gating, the
 *    collaborator MCP key check, and the --restricted launch.
 *
 * The CLI-side claims were verified against 2.1.269 on this machine before any
 * of it was written:
 *
 *   Read /etc/passwd      -> "outside <cwd>; --restricted confines the file
 *                             tools to the working directory"
 *   Bash head /etc/passwd -> blocked, same reason
 *   Bash eval $(printf …) -> "Contains command_substitution" (refused, not asked)
 *   --restricted --tools A,B,C -> exactly 3 tools, i.e. an exact allowlist
 *
 * Run: node scripts/test-collaborator-access.mjs
 */

import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  mayAccess, isConfined, ROLE_OWNER, ROLE_COLLABORATOR,
  COLLABORATOR_MCP_TOOLS, COLLABORATOR_CLAUDE_TOOLS, collaboratorSettings,
} from '../src/access-policy.js';
import * as collaborators from '../src/collaborators.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (...p) => readFileSync(join(root, ...p), 'utf8');

let failures = 0;
const check = (label, ok, detail) => {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail === undefined ? '' : ` -> ${detail}`}`);
};

const owner = { role: ROLE_OWNER, projects: [], roots: {} };
const collab = { role: ROLE_COLLABORATOR, collabKey: 'pc:sam', projects: ['demo'], roots: { demo: '/tmp/wt' } };

// ── Roles ─────────────────────────────────────────────────────────────────
check('a collaborator is confined', isConfined(collab));
check('an owner is not', !isConfined(owner));
check('no principal is not a free pass', !mayAccess(null, 'GET', '/api/state'));

// ── The owner must be entirely unaffected ─────────────────────────────────
// If this ever fails, the single-user install has been broken by the feature
// meant to sit beside it.
const EVERY_AREA = [
  ['GET', '/api/secrets'], ['POST', '/api/secrets'], ['GET', '/api/schedules'],
  ['POST', '/api/terminals/create'], ['GET', '/api/server-logs'], ['POST', '/api/settings'],
  ['GET', '/api/docker/containers'], ['POST', '/api/docker/prune'],
  ['GET', '/api/state'], ['POST', '/api/git/push'], ['GET', '/api/files/read'],
  ['POST', '/api/some/route/added/next/year'],
];
check('owners reach everything, including routes that do not exist yet',
  EVERY_AREA.every(([m, p]) => mayAccess(owner, m, p)));

// ── Default deny ──────────────────────────────────────────────────────────
check('an unlisted route is refused for a collaborator',
  !mayAccess(collab, 'POST', '/api/some/route/added/next/year'));
check('a listed route with the wrong method is refused',
  !mayAccess(collab, 'DELETE', '/api/files/list'));

// ── The things that must never be reachable ───────────────────────────────
const FORBIDDEN = [
  ['GET', '/api/secrets'], ['POST', '/api/secrets'],
  ['GET', '/api/schedules'], ['POST', '/api/schedules'], ['POST', '/api/chat-schedule'],
  ['GET', '/api/settings'], ['POST', '/api/settings'], ['POST', '/api/auth/config'],
  ['POST', '/api/terminals/create'], ['GET', '/api/terminals'],
  ['GET', '/api/server-logs'], ['POST', '/api/maintenance'], ['POST', '/api/update'],
  ['POST', '/api/claude-update'], ['POST', '/api/import'], ['POST', '/api/tunnel'],
  // /api/forwards is open to collaborators but scoped in the routes to their
  // own projects and services (see test-forward-access.mjs).
  ['GET', '/api/docker/status'], ['GET', '/api/docker/containers'], ['POST', '/api/docker/containers/action'],
  ['GET', '/api/docker/images'], ['POST', '/api/docker/prune'], ['POST', '/api/mcp/call'],
  // /api/stats is open to collaborators but scoped to their projects' services
  // with no machine stats (see test-service-stop.mjs).
  ['GET', '/api/usage'], ['GET', '/api/clipboard'],
  ['POST', '/api/collaborators'], ['GET', '/api/collaborators'], ['GET', '/api/approvals'],
  // Git operations that reach past their own branch, or destroy work.
  ['POST', '/api/git/push'], ['POST', '/api/git/pull'],
  ['POST', '/api/git/discard'], ['POST', '/api/git/stageHunk'],
  // The whole repository's: the graph, the stash, branches, and every act (spec 7b, 3.6).
  ['POST', '/api/git/do'], ['POST', '/api/git/preview'], ['POST', '/api/git/cancel'],
  ['GET', '/api/git/graph'], ['GET', '/api/git/refs'], ['GET', '/api/git/stash'], ['GET', '/api/git/compare'],
  ['GET', '/api/git/op'], ['GET', '/api/git/conflicts'], ['GET', '/api/git/conflict'],
  ['GET', '/api/git/blame'], ['GET', '/api/git/file-history'],
  // Their chat must not be switchable into a mode that drops the checks.
  ['POST', '/api/ui-sessions/abc/permission-mode'],
  // Auto-compact changes the owner's own Claude Code settings since phase 4
  // (docs/build/redesign-4.md, 2.4 and 2.5).
  ['POST', '/api/ui-sessions/abc/autocompact'],
  ['GET', '/api/claude-autocompact'], ['POST', '/api/claude-autocompact'],
];
for (const [m, p] of FORBIDDEN) {
  check(`refused: ${m} ${p}`, !mayAccess(collab, m, p));
}

// ── The things they genuinely need ────────────────────────────────────────
const ALLOWED = [
  ['GET', '/api/state'], ['GET', '/api/projects'], ['GET', '/api/files/list'],
  ['GET', '/api/files/read'], ['POST', '/api/files/write'], ['POST', '/api/files/delete'],
  ['GET', '/api/git/info'], ['GET', '/api/git/diff'], ['POST', '/api/git/commit'],
  ['GET', '/api/git/repos'], ['GET', '/api/git/log'], ['GET', '/api/git/show'],
  ['POST', '/api/git/stage'], ['POST', '/api/git/unstage'],
  ['POST', '/api/collab/push'], ['POST', '/api/collab/request'], ['GET', '/api/collab/me'],
  ['GET', '/api/kanban'], ['POST', '/api/kanban'], ['GET', '/api/mindmap'],
  ['POST', '/api/ui-sessions/create'], ['POST', '/api/ui-sessions/abc/send'],
  ['GET', '/api/ui-sessions/preflight'],
  // Their own chat's effort, ultracode and icon, and the model list it
  // switches between (the route scopes the chat to their projects).
  ['POST', '/api/ui-sessions/abc/effort'], ['POST', '/api/ui-sessions/abc/ultracode'],
  ['POST', '/api/ui-sessions/abc/icon'],
  ['GET', '/api/chat-models'],
  ['GET', '/api/services'], ['POST', '/api/services'],
  ['GET', '/api/browsers'],
];
for (const [m, p] of ALLOWED) {
  check(`allowed: ${m} ${p}`, mayAccess(collab, m, p));
}

// ── Tool surfaces ─────────────────────────────────────────────────────────
for (const t of ['secret_get', 'secret_run', 'secret_search', 'schedule_add', 'schedule_delete',
  'enable_tunnel', 'get_usage',
  'capture_display', 'send_file_to_user']) {
  check(`MCP tool withheld: ${t}`, !COLLABORATOR_MCP_TOOLS.has(t));
}
// delete_service is available, but only for services the collaborator created
// (enforced in /api/mcp/call; see test-forward-access.mjs).
for (const t of ['register_service', 'start_service', 'get_service_logs', 'delete_service', 'browser_navigate', 'kanban_add_task']) {
  check(`MCP tool available: ${t}`, COLLABORATOR_MCP_TOOLS.has(t));
}
// --tools under --restricted is an exact allowlist, so an omission here is a
// missing capability rather than a loose one — but Bash present with the path
// confinement is the deliberate trade, and it should not drift silently.
check('Bash is granted deliberately', COLLABORATOR_CLAUDE_TOOLS.includes('Bash'));
check('WebFetch is not granted', !COLLABORATOR_CLAUDE_TOOLS.includes('WebFetch'));

const deny = collaboratorSettings().permissions.deny.join(' ');
for (const cmd of ['sudo', 'systemctl', 'docker', 'apt', 'git push', 'git checkout',
  'git merge', 'git rebase', 'git reset', 'git branch', 'nohup']) {
  check(`denied in their Claude's settings: ${cmd}`, deny.includes(`Bash(${cmd}`));
}
check('the owner’s Claude config is unreadable to them', /Read\(\/\/home\/[^)]*\.claude/.test(deny));

// ── Enforcement points that are easy to delete ────────────────────────────
const webapp = read('src', 'webapp.js');
const ui = read('src', 'claude-ui.js');

check('the gate authorises, not just authenticates',
  /if \(principal && !mayAccess\(principal, req\.method, path\)\)/.test(webapp));
check('checkAccess returns a principal, not a boolean',
  /function checkAccess\(tok\)[\s\S]{0,2400}?role: ROLE_COLLABORATOR/.test(webapp));
check('collaborator expiry is re-checked per request',
  /collaboratorPrincipal\(entry\.collabKey, entry\.username\);\s*if \(!who\) \{ tokens\.delete\(tok\)/.test(webapp));
check('a refresh cannot outlive the invitation',
  /entry\.collabKey && !collaborators\.liveByIdentity\(entry\.collabKey\)\.length/.test(webapp));
check('getProject is shadowed so new routes inherit the scope',
  /const getProject = \(alias\) => \{[\s\S]{0,400}?principal\.projects\.includes/.test(webapp));
{
  // The server's own path functions, run on a real folder with real links (Files: list, read, write, upload, move…).
  const { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync, realpathSync } = await import('node:fs');
  const os = await import('node:os'), path = await import('node:path');
  const { insideReal } = await import('../src/file-transfer.js');
  const cut = webapp.slice(webapp.indexOf('    function fsRootFor(principal, project) {'), webapp.indexOf("    if (path === '/api/files/list' && req.method === 'GET') {"));
  const { resolveFsPath, isInsideRoot } = new Function('isConfined', 'resolve', 'isAbsolute', 'sep', 'insideReal', cut + '\nreturn { resolveFsPath, isInsideRoot };')(isConfined, path.resolve, path.isAbsolute, path.sep, insideReal);
  const base = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'collab-files-')));
  try {
    const wt = path.join(base, 'wt'), out = path.join(base, 'other');
    mkdirSync(path.join(wt, 'src'), { recursive: true }); mkdirSync(out);
    writeFileSync(path.join(wt, 'src', 'a.js'), 'a'); writeFileSync(path.join(out, 'secret.txt'), 's');
    let links = true;
    try {
      symlinkSync(out, path.join(wt, 'way-out'), 'dir'); symlinkSync(path.join(out, 'secret.txt'), path.join(wt, 'secret-link'));
      symlinkSync(path.join(out, 'not-made-yet'), path.join(wt, 'dangling')); symlinkSync(path.join(wt, 'src'), path.join(wt, 'way-in'), 'dir');
    } catch { links = false; } // Windows without the right to make links
    const me = { role: ROLE_COLLABORATOR, projects: ['demo'], roots: { demo: wt } }, project = { alias: 'demo', path: wt };
    const at = (p, o) => { try { return resolveFsPath(project, p, me, o); } catch (e) { return e.outside ? 'refused' : 'broke: ' + e.message; } };
    check('Files: ../.. is refused for a collaborator, wherever it stands', ['../other', '../../', 'src/../../other/secret.txt', '..', '/../other'].every((p) => at(p) === 'refused'));
    check('Files: an outside whole path is read under their root, never as itself', at(path.join(out, 'secret.txt')) !== path.join(out, 'secret.txt') && at('/etc/passwd') === path.join(wt, 'etc', 'passwd'));
    check('Files: their own files, new ones too, by either form', at('src/a.js') === path.join(wt, 'src', 'a.js') && at('/src/a.js') === path.join(wt, 'src', 'a.js') && at(path.join(wt, 'src', 'a.js')) === path.join(wt, 'src', 'a.js') && at('src/new/b.js') === path.join(wt, 'src', 'new', 'b.js') && at('') === wt);
    if (links) {
      check('Files: a link that points outside is refused, and what would be made through it', ['way-out', 'way-out/secret.txt', 'way-out/new.txt', 'secret-link', 'dangling'].every((p) => at(p) === 'refused') && !isInsideRoot(me, project, path.join(wt, 'secret-link')));
      check('Files: the link itself can be renamed or deleted; a link inside is followed', at('secret-link', { link: true }) === path.join(wt, 'secret-link') && at('way-out/secret.txt', { link: true }) === 'refused' && at('way-in/a.js') === path.join(wt, 'way-in', 'a.js'));
    }
    const boss = { role: ROLE_OWNER, projects: [], roots: {} };
    check('Files: the owner still goes above the project', resolveFsPath(project, '../other', boss) === out && resolveFsPath(project, out, boss) === out);
  } finally { rmSync(base, { recursive: true, force: true }); }
  check('Files: a refused path answers 403', /err && err\.outside\) \{ try \{ json\(res, \{ ok: false, error: err\.message \}, 403\)/.test(webapp));
  check('Files: move, copy and the paths of a chat are theirs too, inside only', mayAccess(collab, 'POST', '/api/files/transfer') && mayAccess(collab, 'GET', '/api/files/resolve'));
}
// By its structure, not by a window of characters (F17: the window broke when the function grew): the function's
// own body, found by matching its braces, and the places the state leaves the server.
/** The text of `function <name>(…) { … }` up to its own closing brace, or '' (strings, templates, comments skipped). */
function bodyOf(src, name) {
  const m = new RegExp('function ' + name + '\\([^)]*\\)\\s*\\{').exec(src);
  if (!m) return '';
  let i = m.index + m[0].length, depth = 1;
  const tpl = [];               // brace depths at which a template's ${ } was opened
  while (i < src.length && depth > 0) {
    const c = src[i], n = src[i + 1];
    if (c === '/' && n === '/') { i = src.indexOf('\n', i); if (i < 0) return ''; continue; }
    if (c === '/' && n === '*') { i = src.indexOf('*/', i + 2); if (i < 0) return ''; i += 2; continue; }
    if (c === "'" || c === '"') { i++; while (i < src.length && src[i] !== c) i += src[i] === '\\' ? 2 : 1; i++; continue; }
    if (c === '`' || (c === '}' && tpl.length && tpl[tpl.length - 1] === depth)) {
      if (c === '}') { tpl.pop(); depth--; }
      i++;
      while (i < src.length && src[i] !== '`' && !(src[i] === '$' && src[i + 1] === '{')) i += src[i] === '\\' ? 2 : 1;
      if (src[i] === '$') { depth++; tpl.push(depth); i += 2; } else i++;
      continue;
    }
    if (c === '{') depth++;
    else if (c === '}') depth--;
    i++;
  }
  return depth === 0 ? src.slice(m.index, i) : '';
}
/** Is the state narrowed per principal on every way out? Each part must hold. */
function stateFiltered(src) {
  const body = bodyOf(src, 'filterStateFor');
  // The owner gets the state; anyone confined gets an object named field by field, with no spread of the state.
  const confinedPart = body.split(/if \(!isConfined\(principal\)\) return [^;]*;/)[1] || '';
  const named = !!confinedPart && /scheduled: \[\]/.test(confinedPart) && /factoryRuns: \[\]/.test(confinedPart) && !/\.\.\.state\b/.test(confinedPart);
  const route = /path === '\/api\/state' && req\.method === 'GET'\) \{\s*return json\(res, filterStateFor\(principal, buildState\(\)\)\)/.test(src);
  const pushed = bodyOf(src, 'broadcastState');
  const sse = /filterStateFor\(p, full\)/.test(pushed) && !/JSON\.stringify\(full\)/.test(pushed);
  return { named, route, sse, ok: named && route && sse };
}
{
  const r = stateFiltered(webapp);
  check('state is filtered per principal before it is sent (/api/state, the event stream, field by field)', r.ok);
  if (!r.ok) console.log('     ', JSON.stringify(r));
  // The check itself: it must fail when the filter is gone or loosened.
  const without = webapp.replace(/function filterStateFor\(/, 'function filterStateForGone(');
  const loose = webapp.replace(/(function filterStateFor\(principal, state\) \{[\s\S]*?)scheduled: \[\],/, '$1');
  const spread = webapp.replace(/return \{(\s*)uptime: state\.uptime,/, 'return {$1...state,$1uptime: state.uptime,');
  const route = webapp.replace("return json(res, filterStateFor(principal, buildState()));", 'return json(res, buildState());');
  check('... and that check fails without the filter, without scheduled: [], with the state spread, or with the route unfiltered',
    !stateFiltered(without).ok && !stateFiltered(loose).ok && !stateFiltered(spread).ok && !stateFiltered(route).ok
    && loose !== webapp && spread !== webapp && route !== webapp);
}
check('the websocket refuses terminal traffic',
  /confined && \(msg\.type === 'subscribe'[\s\S]{0,160}?return;/.test(webapp));
check('the websocket checks chat ownership before replaying a transcript',
  /if \(!ownsUiSession\(sid\)\) return;/.test(webapp));
check('the server log is owner-only',
  /subscribe-logs[\s\S]{0,300}?if \(confined\) return;/.test(webapp));
check('the forward cookie is withheld from collaborators',
  /!hasForwardCookie\(req\)\s*\n?\s*&& !isConfined\(principal\)/.test(webapp));
check('a collaborator MCP key is checked against the tool list',
  /COLLABORATOR_MCP_TOOLS\.has\(body\.tool\)/.test(webapp));
check('the MCP alias is forced, not trusted',
  /const allowed = collaborators\.accessesOf\(mcpCollabKey\)[\s\S]{0,300}?Unknown project/.test(webapp));

// ── The alias hole ────────────────────────────────────────────────────────
// Found by driving a real server, not by reading: the route policy ALLOWS
// /api/kanban, and the handler passed the caller's `project` string straight
// to the store without ever resolving a project — so getProject's scoping
// never ran and `?project=<someone-else's>` returned their board with a 200.
// The same shape exists wherever a route takes an alias rather than a project.
check('query aliases are checked at one choke point',
  /for \(const k of \['project', 'alias'\]\)[\s\S]{0,200}?aliasDenied\(v\)/.test(webapp));
check('the kanban body alias is checked',
  /path === '\/api\/kanban' && req\.method === 'POST'[\s\S]{0,400}?aliasDenied\(project\)/.test(webapp));
check('the mindmap read route is scoped for a collaborator',
  /if \(isConfined\(principal\)\)[\s\S]{0,260}?principal\.projects\.map\(p => mindmap\.getMindmap\(p\)\)/.test(webapp));
check('a service must live inside their worktree',
  /A service must run inside your own working folder/.test(webapp));

check('their chat launches --restricted', /args\.push\('--restricted'\)/.test(ui));
check('their chat gets an exact tool allowlist',
  /args\.push\('--tools', COLLABORATOR_CLAUDE_TOOLS\.join\(','\)\)/.test(ui));
check('their chat gets settings it cannot override',
  // collaboratorSettings is spread LAST, so nothing merged in beside it (the
  // commit attribution) can loosen the sandbox or permissions.
  /args\.push\('--settings', JSON\.stringify\(\{[^]{0,300}?\.\.\.collaboratorSettings\(\{[^]{0,1000}?\}\),\s*\}\)\);/.test(ui));
check('their chat cannot be launched with skip-permissions',
  // The rule is chat-defaults.js launchPermissionArgs (only the allow flag for a collaborator, O7); claude-ui uses it.
  /if \(skipPermissions && !collaborator\) return \['--dangerously-skip-permissions'\];/.test(readFileSync(join(root, 'src', 'chat-defaults.js'), 'utf8'))
    && /args\.push\(\.\.\.launchPermissionArgs\(\{ blocked: bypassBlocked, skipPermissions, collaborator: !!collaborator \}\)\);/.test(ui));
check('their chat gets its own MCP key, not the internal one',
  /CRUNDI_API_KEY: collaborator\.apiKey \|\| ''/.test(ui));
// --strict-mcp-config ALONE loads zero servers: it means "only what
// --mcp-config names". Shipped that way once, and every collaborator session
// had no Crundi tools at all (verified 0 vs 93 against the real CLI).
check('--strict-mcp-config is never passed without --mcp-config',
  /args\.push\('--strict-mcp-config'\);\s*\n\s*args\.push\('--mcp-config', collabMcpFile\);/.test(ui));
check('the collaborator key is not written into their worktree',
  /if \(!collaborator\) \{\s*\n\s*try \{ writeMcpConfig\(workdir/.test(ui));
check('the owner sees the port a collaborator\'s service asks for, and it is kept when they allow it, unpublished',
  /tunnelPort: servicePort\(p\.tunnelPort\),[^]{0,120}?tunnelEnabled: false,/.test(webapp) && /const port = servicePort\(body\.tunnelPort\);/.test(webapp));
check('the bridge lists only the collaborator tools for a collaborator',
  /TOOL_SCOPE === 'collaborator'[\s\S]{0,80}?COLLABORATOR_MCP_TOOLS\.has\(t\.name\)/.test(read('src', 'mcp-stdio.js') + read('src', 'mcp-tools.js')));
check('service keys are checked against the caller\u2019s projects',
  /if \(aliasDenied\(serviceAlias\(key\)\)\)/.test(webapp));
check('a collaborator registering a service goes to the owner, over HTTP and MCP',
  (webapp.match(/kind: 'service',/g) || []).length >= 2);
// Worktrees once lived under <dataDir>/worktrees — inside the folder this deny
// list protects — so a collaborator's Claude could not read its own files. The
// rule covers Crundi's API key and every sign-in, so it stays; the worktrees
// moved. These two checks are the invariant that would have caught it.
check('Crundi\u2019s data folder is denied to collaborators',
  collaboratorSettings().permissions.deny.includes('Read(//home/crundi/.config/crundi/**)'));
const deniedFolders = collaboratorSettings().permissions.deny
  .map(r => (r.match(/^Read\(\/(\/.*)\/\*\*\)$/) || [])[1]).filter(Boolean);
const wtRoot = collaborators.worktreeRoot();
check('the worktree root is not inside any folder their Claude is denied',
  !deniedFolders.some(d => wtRoot === d || wtRoot.startsWith(d + '/')), wtRoot);
check('the owner’s private prompt layers are withheld',
  /userLayers: collaborator \? false : userLayers/.test(ui));
check('they cannot answer their own permission prompts',
  /if \(s\.collaborator && !isQuestion\)[\s\S]{0,260}?escalateCb/.test(ui));

// ── Prompts that only ever waited on the owner ────────────────────────────
const allow = collaboratorSettings().permissions.allow || [];
check('collaborator MCP tools are pre-allowed, so they do not each wait on the owner',
  [...COLLABORATOR_MCP_TOOLS].every(t => allow.includes(`mcp__crundi__${t}`)));
// The one thing pre-allowed that is not a tool of theirs: renames. Claude Code
// 2.1.340 asks before every mv even in accept-edits mode; a rename is an edit,
// and the sandbox keeps the shell inside their own worktree.
check('nothing outside the collaborator tool set is pre-allowed, but renames (mv)',
  allow.every(r => r === 'Bash(mv *)' || (r.startsWith('mcp__crundi__') && COLLABORATOR_MCP_TOOLS.has(r.slice('mcp__crundi__'.length)))) && allow.includes('Bash(mv *)'));
check('the approvals inbox does not list an escalated chat card twice',
  /if \(p\.escalated\) continue;/.test(webapp));

// Their sign-ins are theirs: the sessions list, and what Revoke and "everywhere else" may end, are their own families.
check('a collaborator lists and ends only their own sign-ins',
  /const theirs = \(e\) => !collabKey \|\| \(e\.collabKey \|\| ''\) === collabKey;/.test(webapp)
  && /sessions: listSessions\(mine, me\?\.collabKey \|\| ''\)/.test(webapp)
  && (webapp.match(/listSessions\(mine, key\)/g) || []).length === 2
  && !/listSessions\(mine\)/.test(webapp));

console.log(failures ? `\n${failures} failure(s)` : '\nAll collaborator-access checks passed.');
process.exit(failures ? 1 : 0);
