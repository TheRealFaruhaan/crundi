/**
 * access-policy.js — who may call what.
 *
 * Until now Crundi had exactly one trust level. `validateToken` returned a
 * boolean, and past that single line every one of ~120 route handlers was
 * reachable: a shell, the filesystem above project roots, secrets, services,
 * the server log. That is a defensible design for a single-owner tool and the
 * README says so outright.
 *
 * Outside collaborators break that assumption, so this file introduces the
 * missing half: a PRINCIPAL (who is calling) and a POLICY (what that principal
 * may reach).
 *
 * ─── Default deny ───
 *
 * The collaborator policy is an allowlist, and deliberately so. A denylist over
 * 120 routes is wrong the first time someone adds route 121 — the new route is
 * reachable by default and nothing fails loudly. With an allowlist a forgotten
 * route is merely broken for collaborators, which someone reports, rather than
 * silently exposed, which nobody does.
 *
 * ─── This is not the only boundary ───
 *
 * Route access is necessary and nowhere near sufficient. A collaborator's
 * request that reaches an allowed route still has to be SCOPED — to their
 * project, and to their worktree — by the handler itself. See scopeForPath()
 * and the callers of requireScope() in webapp.js. Hiding a tab in the browser
 * is presentation, not security, and is not counted here at all.
 */

import { readdirSync } from 'fs';

/** Roles, most privileged first. */
export const ROLE_OWNER = 'owner';
export const ROLE_COLLABORATOR = 'collaborator';

/**
 * Routes a collaborator may reach, as [method, matcher] pairs.
 *
 * A matcher is a string (exact path) or a RegExp (tested against the path).
 * Anything not listed here is refused with 403 before the handler runs.
 *
 * Every entry carries the reason it is safe, because the reason is the part
 * that rots. "Scoped" means the handler narrows the request to the caller's
 * project or worktree and would be unsafe without that narrowing.
 */
const COLLABORATOR_ROUTES = [
  // ─── Session plumbing ───
  ['POST', '/api/auth/refresh'],            // their own token family only
  ['POST', '/api/auth/logout'],
  ['GET', '/api/auth/methods'],             // pre-gate anyway; listed for clarity
  ['GET', '/api/auth/sessions'],            // scoped: their own families
  ['POST', '/api/auth/sessions/revoke'],    // scoped: their own families
  ['POST', '/api/pair/start'],             // pre-gate anyway. The phone they pair becomes THEM:
  ['POST', '/api/pair/cancel'],            // the same person, the same confinement, nothing more
  ['POST', '/api/pair/status'],            // answers only for a code they asked for themselves
  ['GET', '/api/status'],                   // scoped: their own projects counted, no bot
  ['GET', '/api/session-check'],            // "is my token still good?": says nothing else
  ['GET', '/api/state'],                    // scoped: buildState filters by principal
  ['GET', '/api/events'],                   // scoped: same filter as /api/state

  // ─── Their project ───
  ['GET', '/api/projects'],                 // scoped: only theirs is returned

  // ─── Files, inside their worktree only ───
  // resolveFsPath's absolute-path escape is closed for collaborators and the
  // root is their worktree, not the project. See scopeForPath().
  ['GET', '/api/files/list'],
  ['GET', '/api/files/read'],
  ['GET', '/api/files/search'],
  ['GET', '/api/files/download'],
  ['POST', '/api/files/download-link'],
  ['POST', '/api/files/write'],
  ['POST', '/api/files/create'],
  ['POST', '/api/files/mkdir'],
  ['POST', '/api/files/rename'],
  ['POST', '/api/files/upload'],
  ['POST', '/api/files/delete'],
  ['POST', '/api/files/transfer'],          // sources and destination both inside
  ['GET', '/api/files/resolve'],            // where a path in a chat is, inside only
  ['POST', '/api/resolve-file-path'],
  ['POST', '/api/attachments/upload'],      // into their own folder's crundi_attachments

  // ─── Git: read, stage, commit. Nothing that moves anyone else. ───
  //
  // A worktree has its own HEAD on its own branch, so committing here cannot
  // move the branch you are standing on. These are the operations that stay
  // inside that guarantee.
  //
  // Push is NOT here. It is /api/collab/push below, which pushes their branch
  // and refuses any other — `git push` with the wrong argument is exactly the
  // operation that reaches main. Pull, discard and stageHunk are absent too:
  // pull rewrites their tree from a remote, and discard destroys work with no
  // undo. See COLLABORATOR_NEVER.
  ['GET', '/api/git/repos'],                // their own repository only (the routes leave out above, linkedTo, worktrees)
  ['GET', '/api/git/info'],
  ['GET', '/api/git/diff'],                 // a commit's only when their branch holds it; no range: or stash: (routes)
  ['GET', '/api/git/log'],                  // history, read-only
  ['GET', '/api/git/show'],                 // the same: only commits their branch holds
  ['POST', '/api/git/stage'],
  ['POST', '/api/git/unstage'],
  ['POST', '/api/git/commit'],
  ['POST', '/api/collab/push'],       // their branch only; see handler
  ['GET', '/api/collab/me'],          // who am I, when does it end, what branch
  ['POST', '/api/collab/request'],    // ask the owner for something refused
  ['POST', '/api/collab/cancel'],     // take back a request of their own

  // ─── Board and map, scoped to their project ───
  ['GET', '/api/kanban'],
  ['POST', '/api/kanban'],
  ['GET', '/api/mindmap'],                  // scoped: project passed to the store
  ['POST', '/api/mindmap'],
  ['GET', '/api/media/list'],
  [/^(GET|POST)$/, /^\/api\/media\//],

  // ─── Chat. Not terminals. ───
  // The CLI is reachable only as a chat cell: no PTY, so no shell that is not
  // mediated by Claude Code's own permission checks.
  ['POST', '/api/ui-sessions/create'],      // scoped: their folder, their options only (collaboratorChatOptions)
  ['GET', '/api/ui-sessions/resumable'],
  // Asked before every launch ("is there a heavy transcript to resume?"). It
  // resolves the project through the scoped getProject, so it only ever
  // describes the caller's own worktree. Refused, the launcher silently fell
  // back to a plain launch and a collaborator never saw the resume choice.
  ['GET', '/api/ui-sessions/preflight'],
  // Not autocompact since phase 4: it changes the owner's own Claude Code settings (docs/build/redesign-4.md, 2.4).
  [/^(GET|POST)$/, /^\/api\/ui-sessions\/[^/]+\/(send|cancel-queued|respond|answer-closed|interrupt|close|rename|model|effort|ultracode|icon|history|dismiss-agents)$/],
  // The models a chat can switch to: a list of names, nothing of the machine's.
  ['GET', '/api/chat-models'],

  // ─── Services and browsers: the sanctioned way to run things ───
  // A collaborator gets no terminal, so a dev server has to be a registered
  // service. That is the point: it is visible, named, stoppable, and it does
  // not die with their chat.
  ['GET', '/api/services'],                 // scoped: their project's only
  ['GET', '/api/stats'],                    // scoped: their projects' services, no machine stats
  // Forwards: listed for their projects only; created and removed only for
  // services they registered; public ones go to the owner (all in the routes).
  ['GET', '/api/forwards'],
  ['GET', '/api/forwards/options'],
  ['POST', '/api/forwards'],
  ['DELETE', /^\/api\/forwards\/[a-z0-9-]+$/i],
  ['POST', '/api/services'],                // scoped: forced onto their project
  // delete and tunnel: only on services they created (checked in the route).
  [/^(GET|POST)$/, /^\/api\/services\/[^/]+\/(start|stop|restart|logs|delete|tunnel)$/],
  ['GET', '/api/browsers'],                 // scoped: their projects' only
  [/^(GET|POST)$/, /^\/api\/browsers\//],   // scoped: the alias to open for, the key's alias after that

  ['POST', '/api/push/subscribe'],          // scoped: kept as theirs, sent only their own
];

/**
 * Routes a collaborator must never reach, even if a pattern above widens.
 *
 * Belt and braces: the allowlist is the real control, but these are the ones
 * where a mistake is unrecoverable rather than merely wrong, so they are
 * refused a second time, explicitly, by name.
 */
const COLLABORATOR_NEVER = [
  // Git operations that reach past their own branch, or destroy work.
  // `git push` unqualified can update main; pull rewrites their tree from a
  // remote; discard throws away changes with no undo. A collaborator who needs
  // one of these asks, through /api/collab/request.
  /^\/api\/git\/push$/,
  /^\/api\/git\/pull$/,
  /^\/api\/git\/discard$/,
  /^\/api\/git\/stageHunk$/,
  // The graph, the stash, branches and every act are the whole repository's,
  // other people's work included (spec 7b, 3.6). One rule refuses them all.
  /^\/api\/git\/(do|preview|cancel|graph|refs|stash|compare|op|conflicts|conflict|blame|file-history)$/,
  /^\/api\/secrets/,        // decryption, and the agent-approval queue
  /^\/api\/schedules/,      // arbitrary commands on a timer
  /^\/api\/chat-schedule/,
  /^\/api\/settings/,
  /^\/api\/skills/,        // a skill is instructions Claude runs with the owner's permissions
  /^\/api\/auth\/config/,   // would let them turn auth off
  /^\/api\/terminals/,      // every PTY path
  /^\/api\/server-logs/,    // other people's projects scroll past in here
  /^\/api\/maintenance/,
  /^\/api\/update/,
  /^\/api\/claude-update/,
  /^\/api\/import/,
  /^\/api\/tunnel/,         // exposing a port to the public internet
  /^\/api\/docker/,         // shared docker daemon: other projects' containers, and root by another name
  /^\/api\/mcp\/call/,      // has its own key; collaborators get a scoped one
  /^\/api\/usage/,          // the owner's account spend
  /^\/api\/voice/,          // the owner's voice assistant: their API keys and spend
  /^\/api\/notify/,
  /^\/api\/clipboard/,      // reads the host machine's clipboard
];

function matches(matcher, value) {
  return matcher instanceof RegExp ? matcher.test(value) : matcher === value;
}

/**
 * May this principal call this route?
 *
 * Owners: yes, unchanged — this must stay a no-op for the existing single-user
 * install, or every route gains a new way to break.
 */
export function mayAccess(principal, method, path) {
  if (!principal) return false;
  if (principal.role !== ROLE_COLLABORATOR) return true;
  if (COLLABORATOR_NEVER.some(re => re.test(path))) return false;
  return COLLABORATOR_ROUTES.some(([m, p]) => matches(m, method) && matches(p, path));
}

/** True when this principal is confined to one project and one folder. */
export function isConfined(principal) {
  return !!principal && principal.role === ROLE_COLLABORATOR;
}

/**
 * What a collaborator chooses when starting a chat, out of what was asked for. Each is a word for Claude Code's command
 * line, so none may read as a flag of its own ("--resume" takes an optional value: one that begins with a dash is not
 * its value but the next flag), and a conversation is named by its id.
 */
export function collaboratorChatOptions(asked = {}) {
  const word = (v) => (typeof v === 'string' && v.trim() && !v.trim().startsWith('-') ? v.trim() : '');
  const out = { project: String(asked.project || ''), title: typeof asked.title === 'string' ? asked.title : '' };
  for (const k of ['model', 'effort']) if (word(asked[k])) out[k] = word(asked[k]);
  if (['new', 'continue', 'resume', 'compact'].includes(asked.sessionMode)) out.sessionMode = asked.sessionMode;
  if (/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(String(asked.resumeId || ''))) out.resumeId = String(asked.resumeId);
  return out;
}

/** Is this browser (`alias:name`) one of these projects'? A drawer tab (`drawer:<n>`) is nobody's but the owner's. */
export function browserKeyIn(projects, key) {
  const k = String(key || '');
  return !k.startsWith('drawer:') && k.includes(':') && (projects || []).includes(k.split(':')[0].toLowerCase());
}

/**
 * An address a collaborator's browser may be sent to. The browser runs as the server's own user, so file:// would
 * read every file on the machine, past the sandbox their shell is in. Nor a link-local one: a cloud machine's own keys
 * are handed out there (browser-headless.js stops a page that leads to it).
 */
export function isWebAddress(url) {
  const at = String(url || '').trim();
  if (/^about:blank$/i.test(at)) return true;
  if (!/^https?:\/\//i.test(at)) return false;
  let host; try { host = new URL(at).hostname.toLowerCase(); } catch { return false; }
  return !/^169\.254\.|^\[(fe[89ab]|fd00:ec2:|::ffff:a9fe:)|^metadata\.google\.internal\.?$/.test(host);
}

/**
 * The MCP tools a collaborator's Claude may call.
 *
 * The internal API key reaches every MCP tool, including secret_get and
 * secret_run, and it is handed to every spawned session through .mcp.json. A
 * collaborator's session gets its own key instead, and that key is checked
 * against this list.
 *
 * Services and the browser tools are here on purpose — they are what the
 * collaborator is told to ask Claude for, and they are the reason they do not
 * need a shell.
 */
export const COLLABORATOR_MCP_TOOLS = new Set([
  // Services: the sanctioned way to run a dev server.
  'list_services', 'register_service', 'start_service', 'stop_service', 'restart_service', 'get_service_logs',
  'delete_service',   // their own services only — enforced in the /api/mcp/call handler
  // Ask the owner to run a command outside the sandbox. Nothing runs until the
  // owner has read the exact command and approved it (see webapp.js).
  'request_owner_command',
  // Browser automation against a real browser.
  'browser_open', 'browser_navigate', 'browser_click', 'browser_type', 'browser_fill',
  'browser_select', 'browser_eval', 'browser_snapshot', 'browser_elements', 'browser_console',
  'browser_network', 'browser_cookies', 'browser_pdf', 'browser_read_page', 'browser_screenshot',
  'browser_scroll', 'browser_resize', 'browser_wait', 'browser_go_back', 'browser_go_forward',
  'browser_view_source', 'browser_list', 'browser_close', 'browser_mouse', 'browser_touch',
  // Their own project's board and map.
  'kanban_list', 'kanban_list_column', 'kanban_get_task', 'kanban_add_task', 'kanban_update_task',
  'kanban_move_task', 'kanban_delete_task', 'kanban_add_todo', 'kanban_update_todo', 'kanban_delete_todo',
  'mindmap_list', 'mindmap_search', 'mindmap_get_subtree', 'mindmap_get_children', 'mindmap_get_ancestors',
  'mindmap_add_node', 'mindmap_update_node', 'mindmap_move_node', 'mindmap_delete_node',
  'mindmap_add_note', 'mindmap_remove_note', 'mindmap_link_node', 'mindmap_unlink_node',
  // Syntax check is pure and local.
  'syntax_check',
]);

/**
 * Tools a collaborator's Claude may use from Claude Code's built-in set.
 *
 * Passed to --tools, which under --restricted is an EXACT allowlist rather
 * than an addition — verified against 2.1.269, where naming five tools yielded
 * exactly five. So everything wanted has to appear here, including the ones
 * that are normally implicit.
 *
 * TaskOutput is deliberately absent: Claude Code removed the tool in 2.1.277,
 * and a background task's output is now read with Read, which is already here.
 *
 * Bash is present because development is not possible without it, and because
 * --restricted confines its read and write paths to the working directories
 * and refuses commands it cannot analyse (command substitution is rejected
 * outright rather than escalated). That is a real boundary, not a prompt.
 */
export const COLLABORATOR_CLAUDE_TOOLS = [
  'Bash', 'Read', 'Write', 'Edit', 'NotebookEdit', 'Glob', 'Grep',
  'Task', 'TaskStop', 'Skill', 'ToolSearch', 'WebSearch',
];

/**
 * Settings applied to a collaborator's Claude session via --settings.
 *
 * --restricted ignores the user, project and local settings files, so a
 * collaborator cannot write themselves an allow-rule; --settings still
 * applies, which makes this the one ruleset they cannot edit.
 *
 * These deny rules are a second line, not the first. Their job is the commands
 * that are perfectly analysable and perfectly legitimate-looking, which the
 * path confinement therefore has no reason to stop.
 */
/**
 * Package registries a collaborator's sandboxed shell may reach without asking.
 * Anything else becomes a network permission prompt, which goes to the owner.
 */
export const COLLABORATOR_ALLOWED_DOMAINS = [
  'registry.npmjs.org', 'registry.yarnpkg.com', 'registry.npmmirror.com',
  'pypi.org', 'files.pythonhosted.org',
  'github.com', 'codeload.github.com', 'objects.githubusercontent.com', 'raw.githubusercontent.com',
  'crates.io', 'index.crates.io', 'static.crates.io',
  'proxy.golang.org', 'sum.golang.org',
  'rubygems.org', 'repo.maven.apache.org', 'jsr.io', 'deno.land',
  'cdn.jsdelivr.net', 'unpkg.com',
];

const uniq = (xs) => [...new Set(xs.filter(Boolean))];
const pjoin = (...parts) => parts.join('/').replace(/\/+/g, '/');

/**
 * What of the common dir her chat must not write (review F5, tried with Claude Code 2.1.345): Claude Code binds a
 * worktree's whole common dir writable for git and keeps only its hooks, config and a few more read-only, so the
 * owner's branches, tags, HEAD, index and packed-refs were hers to move. Denied here: every entry beside the way
 * to what is hers (objects, her record, her branch's ref and reflog), level by level, as they are when the chat
 * starts. A deny over a folder would make what is hers inside it read-only too, so it is never one
 * of the folders on her way. Left writable: new entries the owner makes in refs/heads, logs/refs/heads and
 * refs/heads/collab after her chat started (a branch made later), new names beside hers there, and files git
 * makes later at the top of the common dir (packed-refs, a tag folder or a stash that did not exist when the chat
 * started). A packed-refs she writes cannot move a branch that has its own file, which every branch has until git
 * packs them. With no branch of hers known, nothing in refs/heads is hers: all of it is denied (fail closed).
 */
export function ownerGitDenyWrite(commonDir, branch, list = (d) => readdirSync(d)) {
  if (!commonDir) return [];
  const out = [];
  const ls = (d) => { try { return list(d); } catch { return []; } };
  // At `dir`, deny every entry but `keep`.
  const level = (dir, keep) => {
    for (const n of ls(dir)) if (!keep.includes(n)) out.push(pjoin(dir, n));
  };
  const parts = String(branch).split('/').filter(Boolean);
  // Only what exists: a deny on a name that does not is held by a stand-in git cannot read (tried: packed-refs,
  // "couldn't read … Permission denied", every git command fails).
  level(commonDir, ['objects', 'refs', 'logs', 'worktrees']);
  for (const top of ['refs', 'logs/refs']) {
    const base = pjoin(commonDir, top);
    level(base, ['heads']);
    let at = pjoin(base, 'heads');
    for (let i = 0; i < parts.length; i++) {
      // The last part is her branch's own file: what is beside it is another branch.
      level(at, [parts[i]]);
      at = pjoin(at, parts[i]);
    }
    if (!parts.length) level(at, []);
  }
  level(pjoin(commonDir, 'logs'), ['refs']);
  // The other records are read-denied (otherRecords); what is written to their empty stand-ins goes nowhere.
  return [...new Set(out)];
}

/** The records in `<commonDir>/worktrees` other than `gitDir` (hers), as paths; none when hers is not one of them. */
export function otherRecords(commonDir, gitDir, list = (d) => readdirSync(d)) {
  const at = commonDir ? pjoin(commonDir, 'worktrees') : '';
  if (!at || !gitDir || !String(gitDir).startsWith(at + '/')) return [];
  const own = String(gitDir).slice(at.length + 1).replace(/\/+$/, '');
  let names = [];
  try { names = list(at); } catch { return []; }
  return names.filter((n) => n !== own).map((n) => pjoin(at, n));
}

/**
 * The sandbox block for a collaborator's chat.
 *
 * Writes default to the working directory only. Git in a worktree also writes
 * into the MAIN repository, so exactly those paths are opened: the shared
 * object store, this worktree's own metadata folder, and the ref (and reflog)
 * directory of their own branch. Never the main repo's hooks or config — a
 * hook written there would run the next time the owner used git.
 *
 * Reads: the server's home is shut whole (keys and sign-ins of every kind lie
 * in it, under names nobody can list), and what a shell needs from it comes
 * back in homeRead: the programs on PATH and git's settings (chatHomeRead in
 * collab-sandbox.js, one list with the services' sandbox). Claude itself runs
 * outside this sandbox and reads its own files as before.
 */
export function collaboratorSandbox({
  root = '', gitDir = '', commonDir = '', branch = '', cacheDir = '',
  worktreesRoot = '', projectsDir = '', dataDir = '', home = '', homeRead = [], extraDenyRead = [],
  extraDomains = [],
} = {}) {
  const branchDir = branch.includes('/') ? branch.slice(0, branch.lastIndexOf('/')) : '';
  const refDir = commonDir ? pjoin(commonDir, 'refs', 'heads', branchDir) : '';
  const logDir = commonDir ? pjoin(commonDir, 'logs', 'refs', 'heads', branchDir) : '';
  // The common dir is read whole (git reads its refs, objects, config and packed-refs), but not the records of the
  // other worktrees in it: their folders and branches are not hers to see (docs/build/next-4.md, Collaborators;
  // review F5). Each other record is denied by name, as they are when the chat starts, and hers is not: a deny over
  // the whole worktrees/ folder with hers allowed back leaves hers read-only under Claude Code's write block on git
  // folders (2.1.345, tried), and git could then not commit. `git worktree list` names the main working copy and
  // hers only. Left: the records' names in a listing of worktrees/, and a worktree made after the chat started
  // (it is denied from the chat's next start).
  const records = otherRecords(commonDir, gitDir);
  return {
    enabled: true,
    // Exit rather than run the shell unsandboxed if the sandbox cannot start.
    failIfUnavailable: true,
    autoAllowBashIfSandboxed: true,
    // No dangerouslyDisableSandbox escape hatch.
    allowUnsandboxedCommands: false,
    // Plus whatever the owner chose "Always" for, for this person.
    network: { allowedDomains: uniq([...COLLABORATOR_ALLOWED_DOMAINS, ...(extraDomains || [])]) },
    filesystem: {
      denyRead: uniq([
        home, projectsDir, worktreesRoot, dataDir, ...records,
        '/root',
        ...(extraDenyRead || []),
      ]),
      allowRead: uniq([...(homeRead || []), root, commonDir, gitDir, cacheDir]),
      allowWrite: uniq([
        commonDir && pjoin(commonDir, 'objects'),
        gitDir,
        refDir, logDir,
        cacheDir,
      ]),
      denyWrite: uniq(ownerGitDenyWrite(commonDir, branch)),
    },
  };
}

export function collaboratorSettings(sandboxOpts = null) {
  return {
    ...(sandboxOpts ? { sandbox: collaboratorSandbox(sandboxOpts) } : {}),
    permissions: {
      // Pre-allowed, or every one of these prompts — and a collaborator's
      // prompts go to the OWNER. Seen in a real turn: register_service sat on
      // "PERMISSION pending escalated=True", and list_services and every
      // browser_* call would have done the same. The server already scopes
      // each tool to the caller's key (other projects 403, secrets 403,
      // register_service becomes an owner approval), so the prompt only ever
      // added a wait.
      // Also renames: Claude Code 2.1.340 asks before every mv even in
      // accept-edits mode. A rename is an edit, and the sandbox keeps the
      // shell inside the collaborator's own worktree.
      allow: [...[...COLLABORATOR_MCP_TOOLS].map(t => `mcp__crundi__${t}`), 'Bash(mv *)'],
      deny: [
        // This box has passwordless sudo. Nothing else on the list matters if
        // this one is reachable.
        'Bash(sudo:*)', 'Bash(su:*)', 'Bash(doas:*)',
        // The service manager, the container daemon and the package manager
        // all reach the whole machine, not just this project.
        'Bash(systemctl:*)', 'Bash(journalctl:*)', 'Bash(service:*)',
        'Bash(docker:*)', 'Bash(docker-compose:*)', 'Bash(podman:*)',
        'Bash(apt:*)', 'Bash(apt-get:*)', 'Bash(dpkg:*)', 'Bash(snap:*)',
        // Crundi's own control surfaces.
        'Bash(crundi:*)', 'Bash(pm2:*)',
        // Credentials and other people's work live under these. Crundi's own
        // data folder holds the API key, every sign-in and the secrets store.
        //
        // No worktree may live under a path denied here. They once did
        // (<dataDir>/worktrees), and this rule then stopped a collaborator's
        // Claude reading its own working folder — "File is in a directory that
        // is denied by your permission settings". The rule is worth keeping, so
        // the worktrees moved: collaborators.js refuses a root inside Crundi's
        // data folder, and the access test checks the two never overlap.
        'Read(//home/crundi/.claude/**)', 'Read(//home/crundi/.config/crundi/**)',
        'Read(//home/crundi/.ssh/**)', 'Read(//root/**)', 'Read(//etc/shadow)',
        'Edit(//home/crundi/.claude/**)', 'Edit(//home/crundi/.config/crundi/**)',
        // A dev server started from a shell outlives nothing and is visible to
        // no one. Services exist for this.
        'Bash(nohup:*)', 'Bash(disown:*)',
        // Git, through Bash, reaches the same places the HTTP routes were
        // stopped from reaching. Their worktree is on its own branch and is
        // theirs to commit to; everything that leaves that branch is the
        // owner's to do. `push` is denied outright rather than pattern-matched
        // on a ref, because the refspec forms are too many to enumerate and
        // the Push button exists for the one case that is wanted.
        'Bash(git push:*)', 'Bash(git checkout:*)', 'Bash(git switch:*)',
        'Bash(git merge:*)', 'Bash(git rebase:*)', 'Bash(git reset:*)',
        'Bash(git branch:*)', 'Bash(git worktree:*)', 'Bash(git remote:*)',
        'Bash(git clean:*)', 'Bash(git cherry-pick:*)', 'Bash(git tag:*)',
        'Bash(git config:*)', 'Bash(git filter-branch:*)', 'Bash(git update-ref:*)',
      ],
    },
  };
}
