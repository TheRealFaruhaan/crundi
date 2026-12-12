# Workers: the link protocol (phase 1)

The contract between the Crundi server (`src/workers*.js`) and the worker
program (`worker/`, Rust, crate `crundi-worker`). Plan: `specs/cluster-plan.md`.
Phase 1: join, the link, info and labels, pause, the PC terminal. No jobs yet.

Everything here is versioned by `proto` (now 1) and by capability lists, so
either side can be newer (the backwards-compatibility rule): unknown message
types are ignored, unknown fields are ignored, and a feature is used only
when the other side lists it.

## Joining

1. The owner makes a join code on the server (Workers tab, Add a PC):
   `POST /api/workers {action:"code"}` -> `{ code, expiresAt }`. 8 characters
   from `ABCDEFGHJKMNPQRSTUVWXYZ23456789`, single use, 10 minutes, memory only.
2. The worker trades it, unauthenticated except for the code:
   `POST /api/workers/join` with
   `{ code, name, deviceId?, kind: "tray"|"headless"|"electron"|"native", version, os }`
   -> `200 { ok:true, id, key, name }` or `4xx { ok:false, error }`.
   `key` is `cw_<id>.<secret>` (id `w` + 10 hex; secret 32 bytes base64url),
   shown once; the server keeps only its SHA-256.
3. The PC client joins without a code: signed in as the owner it calls
   `POST /api/workers {action:"join-self", name, deviceId, kind:"electron", version, os}`
   -> the same `{ id, key, name }`. One worker per deviceId: the same device
   joining again gets a new key for the same worker id.
4. Rate limit on /api/workers/join: 10 failed codes per IP per 10 minutes.

The worker stores `{ server, id, key, name, workDir, allowChats, allowCommands }`
in its config file (see "The worker program").

## The link

`GET /api/workers/link` upgraded to a websocket, with
`Authorization: Bearer cw_<id>.<secret>` (or `?key=` for clients that cannot
set headers). 401 for a bad, revoked or removed key. A second link for the
same worker replaces the first (the old one gets `{type:"bye",reason:"replaced"}`
and is closed).

Text frames are JSON objects with a `type`. Binary frames are reserved for
phase 2 streams (net-tunnel framing); phase 1 ignores them.

Keepalive: the server pings every 25 s (websocket ping); a link with no pong
for 60 s is closed. The worker reconnects with backoff 1 s doubling to 60 s,
with jitter; after a 401 it stops and shows "this PC was removed" (tray) or
exits 3 (headless).

### Worker -> server

- `hello` (first frame, required):
  `{ type:"hello", proto:1, version, kind, name, deviceId?, caps:[...], info }`
  caps in phase 1: `["info","terminal","pause"]`.
- `info` every 30 s and on change: `{ type:"info", info }` where `info` is
  ```
  { os: "windows"|"macos"|"linux", osVersion, arch, hostname,
    cpu: { model, cores, threads }, ramMb, ramFreeMb, load: [1m,5m,15m]|null,
    gpus: [{ vendor, name, vramMb? }],
    disk: { path, freeMb, totalMb },            // of the work folder
    workDir, onBattery: bool|null, idleSec: int|null,
    tools: { git:"2.43.0", node:"20.11.1", cargo:"1.83.0", ... },  // found ones only
    allow: { chats: bool, commands: bool },
    paused: bool }
  ```
  Tools probed (version string or absent): git, gh, node, npm, python
  (python3/python), cargo, rustc, go, java, ffmpeg, docker, claude
  (and `claudeLoggedIn: bool|null` beside it, phase 2).
- `paused`: `{ type:"paused", paused:bool, by:"pc" }` when the person pauses
  from the tray (also reflected in the next info).
- `term.data`: `{ type:"term.data", ref, b64 }` output of a terminal.
- `term.exit`: `{ type:"term.exit", ref, code }`.
- `term.error`: `{ type:"term.error", ref, error }`.
- `log`: `{ type:"log", level:"info"|"warn"|"error", text }` (shown on the
  worker's page, last 200 kept).

### Server -> worker

- `welcome` (answer to hello): `{ type:"welcome", proto:1, id, name, server:{version}, caps:[...], settings:{ allowChats, allowCommands, paused } }`
  caps in phase 1: `["terminal","pause","rename"]`.
- `settings`: `{ type:"settings", name?, allowChats?, allowCommands?, paused? }`
  when the owner changes them. The worker applies and persists them and
  sends a fresh `info`.
- `term.open`: `{ type:"term.open", ref, cols, rows, cwd? }` open a shell
  (Windows: PowerShell if present, else cmd; macOS/Linux: the user's $SHELL
  as a login shell, else /bin/sh). cwd default: the work folder.
- `term.input`: `{ type:"term.input", ref, b64 }`.
- `term.resize`: `{ type:"term.resize", ref, cols, rows }`.
- `term.close`: `{ type:"term.close", ref }`.
- `bye`: `{ type:"bye", reason:"revoked"|"removed"|"replaced" }` then close.
  On revoked/removed the worker forgets its key.

`ref` is a server-chosen string (<= 40 chars). At most 8 terminals per
worker. Terminals are not refused while paused (pause holds jobs, not the
owner's own shell).

## Labels

The server derives labels from info, and the owner may add his own (free
text, `[a-z0-9:._-]`, up to 20):
`os:<os>`, `arch:<arch>`, `ram:<GB rounded down>g`, `cores:<threads>`,
`gpu:<vendor>` per GPU, `tool:<name>` per tool found.
Jobs (phase 2) ask for labels; a PC name is an override.

## Server HTTP API (owner only, never collaborators)

- `GET /api/workers` -> `{ workers:[...], codes:[{code,expiresAt}] }` where a worker is
  `{ id, name, kind, version, online, connectedSince, lastSeenAt, info, labels, customLabels, allowChats, allowCommands, paused, pausedBy, createdAt, deviceId, logs:[...] }`
- `POST /api/workers` `{ action, ... }`:
  `code` | `join-self` | `rename {id,name}` | `set {id, allowChats?, allowCommands?, paused?, labels?}` |
  `revoke {id}` (key invalid, worker kept, shown as revoked; `reissue` makes a new join code for it) |
  `remove {id}` | `history {id}` (the event log: joined, connected, disconnected, renamed, paused, terminal opened/closed, revoked).
- UI updates: the server pushes `{ type:"workers" }` on the owner's UI
  websockets (and an SSE event `workers` on /api/events) whenever anything
  changes, batched over 50 ms; the page refetches.
- UI terminal over the UI websocket (owner only), as the Docker shell:
  `worker-term-open {ref, worker, cols, rows}`, `worker-term-input {ref, data}`,
  `worker-term-resize {ref, cols, rows}`, `worker-term-close {ref}`;
  back: `worker-term-data {ref, data}`, `worker-term-exit {ref, code}`,
  `worker-term-error {ref, error}`. Closing the page closes its terminals.

## MCP

`worker_list` (owner chats only): the workers with online, labels, info
summary and allow switches. Phase 2 adds `worker_run` / `worker_job`.

## The worker program (`worker/`)

- Rust crate `crundi-worker`, lib + bin, edition 2021.
- Feature `tray` (default): tray icon and menu (status line; Pause/Resume;
  Open work folder; Join a server... when not joined; Start at login
  on/off; Quit). Without it (`--no-default-features`), headless only.
- CLI:
  - `crundi-worker` : tray if built with it and a desktop is there, else headless.
  - `crundi-worker --headless` : no tray, logs to stderr.
  - `crundi-worker join <server-url> <code> [--name N] [--work-dir D]` : join and save.
  - `crundi-worker --key <cw_...> --server <url> [--work-dir D] --embedded` :
    run with a key given by the PC client (not saved; the client owns it).
  - `crundi-worker status` : print config and whether joined.
  - `crundi-worker install-service` (Linux): write and enable a systemd user
    unit; `uninstall-service`.
  - `crundi-worker autostart on|off` (desktop: Windows Run key, macOS
    LaunchAgent, Linux XDG autostart).
  - `--config <path>` overrides the config file.
- Config: `<config dir>/crundi-worker/config.json` (dirs::config_dir).
  Work folder default `~/crundi-work`.
- Tray first run (not joined): "Join a server..." opens a one-page setup
  served on 127.0.0.1 (random port, one-time token in the URL) in the
  default browser: server address, join code, name, work folder.
- Embedded mode (Electron client): stdout lines are JSON status events for
  the client (`{"event":"status","online":true,...}`), stdin closing means
  exit.

# Phase 2: commands on a PC

A chat (the owner's, never a collaborator's) runs a command on a worker and
gets its output and files back. Caps: the worker adds `"jobs"` to hello caps;
the server adds `"jobs"` to welcome caps. Neither side sends job messages to
a peer that does not list it.

## Where the code comes from (`source`)

- `git` (default when the project has a GitHub/https remote): the PC clones
  `git.url` into `<workDir>/<project>` the first time (its own git and
  credentials; GitHub SSH URLs are sent as https), then for each job:
  `git fetch origin <branch>`; if `git.commit` is still not there it asks the
  server for a bundle (`job.need`, see "The bundle" below), fetches the bundle, then
  `git checkout --force -B crundi/job <commit>` and `git clean -fdq -e <cache dirs>`
  is NOT run (build caches stay: target/, node_modules/, dist/ and the like
  persist between jobs, which is the point). Nothing is pushed or created on
  GitHub. Uncommitted server changes are not sent (the result says so).
- `copy`: a bare copy over the link, no git needed on the PC, into
  `<workDir>/<project>@copy`. The PC sends a manifest of what it has
  (`job.manifest`: path -> [size, sha256]); the server sends only new and
  changed files as a tar stream plus a list of removed paths (`job.files`).
  Excluded (`COPY_EXCLUDE` in src/workers-jobs.js), as folder names at any
  depth: `.git`, `.crundi`, `.crundi-jobs`, and the folders that are never
  source (`COPY_NEVER_SOURCE`): `node_modules`, `target`, `dist`, `build`,
  `.next`, `__pycache__`, `.venv`, `venv`, `.gradle`, `.cache`, `.nuxt`,
  `.svelte-kit`, `.turbo`, `.parcel-cache`, `.pytest_cache`, `.mypy_cache`,
  `.ruff_cache`, `.tox`, `.eggs`; plus `.crundiignore` lines; with git on the
  server, only tracked + untracked-not-ignored files
  (`git ls-files -co --exclude-standard`).
  The kept copy is the cache: unchanged files are not sent again, and build
  folders in it persist. The removed list never names a file inside an
  excluded folder: what is there on the PC is the PC's. (A PC that got a
  `.venv` or `.gradle` with a copy made before those names were excluded
  keeps it whole: it is not removed, and it is no longer refreshed.)
- `none`: run in `<workDir>/<project>` (or the work folder) as it is.

## The bundle (`job.need` / `chat.need`, kind `bundle`)

For commits GitHub does not have. The server makes it FOR `git.commit` (the
commit of the job, or of the chat's folder when it was started or last
synced), not for wherever the branch or HEAD is by then: the bundled ref is
`refs/heads/<branch>` when that points at the commit, else a temporary ref
(`refs/crundi-tmp/bundle-<hex>`, deleted once the bundle is made).

What is left out is decided only by what the PC says it has:

- `have`: one commit (the newer of `origin/<branch>` and
  `refs/crundi-bundle/heads/<branch>`), `''` when there is none. All an older
  worker sends.
- `haves` (optional, newer workers): the tips of everything in the PC's clone
  (`refs/remotes/*` first, then `refs/crundi-bundle/*`, then `refs/heads/*`,
  newest first, at most 64). The server reads at most 128.
- `full: true` (optional): leave nothing out.

The server leaves out `have` and `haves` where it has those commits itself,
and ignores the rest. With nothing usable, or `full`, the bundle is the whole
history up to the commit. It never leaves out "what is on GitHub" by its own
`origin/*`: a PC's clone is as old as its last fetch of that one branch, so it
may lack what GitHub got since, and git refuses a bundle that stands on a
commit the clone lacks ("Repository lacks these prerequisite commits").

The worker fetches the bundle with `+refs/*:refs/crundi-bundle/*`. If the
commit is still missing it asks ONCE more with `full: true`; if that fails too
the job (or chat) fails with git's own words: `the server's bundle did not
give commit <sha12>: git said: ...`. After a bundle it keeps
`refs/crundi-bundle/last` at the commit and drops any
`refs/crundi-bundle/crundi-tmp/*` it brought.

Compatibility: an older server ignores `haves` and `full` and answers both
requests as before (a bundle of the branch without its `origin/*`); where that
bundle cannot be used, the worker's error now says why. An older worker sends
only `have` and fetches the same way; it gets the commit, with the whole
history when it has nothing to name.

## A copy that leaves files out, and code that cannot be sent (cap `source-errors`)

A copy (`job.files` / `chat.files`) is made from what the server can read.

- One file's trouble is that file's: a file the server cannot read
  (`permission denied`), one that is gone by the time it is read (`no longer
  there`), a socket or pipe (`not a regular file`), a folder that cannot be
  listed (path ending in `/`). It is left out and the copy carries on. Each
  file is opened and measured before its tar header is written.
- The last piece lists them: `skipped: [{ path, reason }]` (at most 200) and
  `skippedCount` (all of them). The worker says so in the job's log. The
  server says it where the person looks: a line in the chat ("Not copied to
  <PC>: a/b.toml (permission denied), ... and N more."), or the job's `notes`.
  A skipped file is not recorded in copies.json; the next copy tries it again.
- A large file is streamed after its header. If it shrinks or a read fails
  partway, the rest is padded (the stream stays a tar), the path is in
  `skipped` ("it changed while it was being read") AND in `removed`, so the
  PC deletes what it unpacked there instead of keeping a look-alike.
- While the server is still comparing files (nothing to send yet) it sends
  EMPTY pieces (`b64: ""`, `last: false`, the next `seq`) at least every 20
  seconds. Every worker, old or new, takes them for what they are, and its
  10-minute wait for the server starts again.
- Progress is the server's to show (it knows what it has sent): one chat line,
  rewritten about once a second and removed when the copy is over
  ("Copying the project to <PC>: 1,240 of 3,180 files, 120 of 297 MB";
  "Comparing the project with the copy on <PC>: ..."); for a job, its `detail`.
  Nothing is sent to the worker for it.

When the code cannot be sent at all (the project folder cannot be read, the
PC drops off mid-stream, a bundle cannot be made, anything thrown), the job
or the chat being started ENDS AT ONCE on the server with the reason
("Could not copy the project to <PC>: ...", "Could not make a git bundle:
..."). It used to be logged only, and the PC sat out its 10 minutes.

- A worker with cap `source-errors` is also sent a last piece with the reason:
  `{ type:"job.files"|"chat.files"|"job.bundle"|"chat.bundle", seq, b64:"",
  last:true, error:"..." }`. It fails the job or refuses the chat with that
  text (`the server could not send it: ...`), unpacks nothing of what came
  before, and does not ask again (no `full` request after a bundle's error).
- A worker without the cap ignores `error` and would unpack a broken stream as
  a whole copy, so it gets no last piece: the server sends `job.cancel`, or
  `chat.kill` for a chat being started.
- A chat that is already running (a `chat.sync` asked for the commit) is not
  ended by a bundle that cannot be made: with the cap the PC is told (its
  sync answers `ok:false` at once); without it, as before.
- What the PC reports afterwards (`chat.refused "closed while preparing"`,
  `job.exit` with its own error) does not replace the server's reason.
- A newer worker with an older server: nothing new arrives; as before.

## Messages (server -> worker)

- `job.start`:
  ```
  { type:"job.start", job:"j<hex>", project:"<alias>", command:"...",
    source:"git"|"copy"|"none",
    git?: { url, branch, commit },
    cwd?: "relative/sub/dir",            // inside the project folder
    env?: { NAME: "value" },
    timeoutSec: 7200, artifacts: ["glob", ...], lowPriority: true }
  ```
  The worker answers `job.accepted` or `job.refused {job, error}` (paused,
  commands not allowed, already running one: one job at a time in phase 2).
- `job.bundle`: `{ type:"job.bundle", job, seq, b64, last:bool, error? }` chunks of a
  git bundle (answer to `job.need`).
- `job.files`: `{ type:"job.files", job, seq, b64, last:bool, removed?:[paths],
  skipped?:[{path, reason}], skippedCount?, error? }`
  chunks of a tar (uncompressed) of new/changed files; `removed` on the last.
  `skipped`, `error` and empty pieces: see the section above.
- `job.cancel`: `{ type:"job.cancel", job }` -> kill the process tree.
- `job.attach`: `{ type:"job.attach", job, from }` after a reconnect: resend
  output from byte offset `from`, then carry on live.

## Messages (worker -> server)

- `job.accepted` / `job.refused`.
- `job.need`: `{ type:"job.need", job, kind:"bundle", have:"<sha or ''>",
  haves?:["<sha>", ...], full?:true }` or
  `{ type:"job.manifest", job, files:{ "path": [size, "sha256hex"] } }` (copy).
- `job.status`: `{ type:"job.status", job, phase:"preparing"|"running"|"collecting", detail }`.
- `job.out`: `{ type:"job.out", job, off, b64 }` output (stdout and stderr
  together, in order) from byte offset `off` of the job's log. The worker
  spools the whole log to `<workDir>/.crundi-jobs/<job>.log` so it can be
  resent.
- `job.exit`: `{ type:"job.exit", job, code, signal?, durationMs, timedOut?:bool, cancelled?:bool }`.
- `job.artifact`: `{ type:"job.artifact", job, seq, b64, last:bool, count, bytes }`
  chunks of a .tar.gz of the files matching `artifacts` (relative to the
  project folder; at most 2 GB; `count` 0 when nothing matched), sent after
  job.exit and before `job.done`.
- `job.done`: `{ type:"job.done", job }` nothing more is coming.
- In `hello`, `jobs: [{ job, state:"running"|"finished", logBytes }]` for jobs
  it still knows (running, or finished within the last hour and not yet
  done-acknowledged), so the server can `job.attach`.

Chunks are at most 512 KB of data before base64. The process runs in the
project folder (or `cwd` under it) with the user's login environment plus
`env`, through the platform shell (`sh -lc` / `cmd /c` or PowerShell), at low
priority when `lowPriority` (unix: nice 10; Windows:
BELOW_NORMAL_PRIORITY_CLASS). Timeout kills the process tree.

## The link dropping

A job keeps running on the PC when the link drops. On reconnect the worker
lists it in hello; the server sends `job.attach {from: bytes it has}`. A job
whose PC stays away longer than 30 minutes is marked lost on the server
(the PC still finishes it; its result is dropped).

## MCP (owner chats only)

- `worker_run { command, worker?, labels?, source?, branch?, cwd?, artifacts?, env?, timeoutMinutes?, wait? }`
  picks the worker (by id/name, else the first online, unpaused, commands
  allowed, idle one matching every label), starts the job in this chat's
  project and, with `wait` (default true), waits up to 10 minutes for it to
  end. Returns `{ ok, job, worker, exitCode, durationMs, tail (last 4 KB),
  log (server path), artifacts: { path, bytes, count } | null, notes:[...] }`
  or, still running, `{ ok, job, running:true, ... }`.
- `worker_job { job, action: "status"|"log"|"cancel"|"wait", tailBytes? }`.

The server keeps jobs in `<data>/workers/jobs.json` (last 200) with logs in
`<data>/workers/jobs/<job>.log` and artifacts in
`<data>/workers/artifacts/<job>.tar.gz` (kept 7 days). The Workers tab shows
a PC's jobs with their live log.

## Settled while building phase 2

- Copy removals: the server lists in `removed` only paths an earlier copy to
  that PC and project had (kept in `<data>/workers/copies.json`) and the
  server no longer has. Anything else in the PC's folder (what a build made)
  is the PC's and is never removed. Unknown history: nothing is removed.
- A job that fails before its command runs (clone, copy, bad cwd, cancelled
  while preparing): `job.exit` has `code: -1`, `durationMs: 0` and `error`.
- Killed by a signal (unix): `code` 128 + signal, `signal` set.
- `job.attach` for a job the PC no longer has: `job.done {unknown:true}`; the
  server marks it lost.
- Commands get `CRUNDI_JOB=<job>` in their environment. `durationMs` is the
  command's alone. Windows runs `cmd /d /s /c`, at BELOW_NORMAL priority; the
  whole process tree is killed on cancel or timeout (taskkill /T /F).
- A job waits at most 10 minutes for a bundle or the files; then it fails.

# Phase 4: whole chats on a PC (and phase 5: factory steps on a PC)

Caps: worker adds `"chats"` to hello caps; server adds `"chats"` to welcome.

## How a chat runs on a PC

The server's chat machinery (src/claude-ui.js) is unchanged above the
process: it spawns through a launcher, `launch({ bin, args, cwd, env }) ->
{ stdin, stdout, stderr, kill(), on('exit', code) }`. The local launcher is
today's child_process.spawn. The worker launcher (src/workers-chats.js) sends
`chat.spawn` and maps the three pipes onto link messages. stream-json parsing,
cards, permissions and the factory adapter stay as they are.

- The PC runs ITS OWN `claude` (installed and signed in there: the owner's
  own subscription; no Agent SDK). Missing: the chat is refused with
  "Install Claude Code on <PC>: curl -fsSL https://claude.ai/install.sh | bash
  (Windows: irm https://claude.ai/install.ps1 | iex), then run claude once to
  sign in" and the worker reports `tools.claude`.
- MCP: the PC has no Node (often). The worker binary is the chat's MCP
  server: claude is given `--mcp-config <file>` naming
  `{"mcpServers":{"crundi":{"command":"<worker exe>","args":["mcp","--chat","<chat>","--port","<p>","--token","<t>"]}}}`.
  `crundi-worker mcp` speaks MCP (JSON-RPC 2.0 over stdio, protocol
  2024-11-05: initialize, tools/list, tools/call, ping, notifications) and
  relays tools/list and tools/call over loopback TCP (127.0.0.1:<p>, one-time
  token <t>) to the running worker, which sends them over the link:
  `mcp.list {chat, req}` -> `mcp.tools {req, tools}` and
  `mcp.call {chat, req, tool, args}` -> `mcp.result {req, result}` (result is
  the server's JSON answer; the stdio side wraps it as MCP content, images
  as image content like mcp-stdio.js does). The server runs every tool as it
  does today, as that chat (its session id, project, chat token; never the
  internal API key on the PC).
- Permission prompts: as today, through stream-json (`--permission-prompt-tool stdio`).

## Messages

Server -> worker:
- `chat.spawn { chat, project, args:[...claude args...], source, git?, cwd?, env, resumeSessionId? }`
  The worker prepares the folder like a job (git: local branch `pc/<chat>`
  from git.commit, created once and kept for the chat's life; copy:
  `<project>@copy`), writes the MCP config, and starts `claude <args>` in it
  with stdin/stdout/stderr piped, NOT at low priority. Answers
  `chat.started { chat, pid }` or `chat.refused { chat, error }`.
- `chat.in { chat, b64 }` bytes for claude's stdin.
- `chat.kill { chat, signal? }` (interrupt = SIGINT; close = SIGTERM then kill).
- `chat.attach { chat, from }` after a reconnect: resend stdout from byte `from`.
- `chat.pull { chat, req, base }` -> the PC answers with the work since
  `base` (the commit the chat started from): `chat.bundle { chat, req, seq, b64, last, head }`
  (a git bundle of `pc/<chat>` with `^base`, empty when head == base) then
  `chat.patch { chat, req, b64 }` (`git diff --binary HEAD`, uncommitted
  work, may be empty). Copy source: `chat.files { chat, req, seq, b64, last, removed:[] }`
  (a tar of files changed since the copy, by the copy manifest) instead.
  Newer servers add `have:[sha]` (commits the server has: the PC leaves out
  every one it knows, `^have`, so only missing commits travel) and
  `chunks:true` (the PC sends the patch as `chat.patch { chat, req, seq, b64, last }`
  in 512 KB pieces, like the bundle). An older worker ignores both and sends
  one `chat.patch`; the server takes either (messages up to 64 MB).
- `chat.pullCancel { chat, req }`: stop sending that pull (cap `pull-preview`).
- `mcp.tools { req, tools }`, `mcp.result { req, result }`.
- `mcp.need { req, chat, id, path, from, max, folder?, folderMax? }`: send
  the file this call names (see "Files a tool call names" below).

Worker -> server:
- `chat.started`, `chat.refused`.
- `chat.out { chat, stream:"stdout"|"stderr", off, b64 }` (stdout offsets
  count stdout bytes only; spooled to `<workDir>/.crundi-chats/<chat>.out`).
- `chat.exit { chat, code, signal? }`.
- `mcp.list`, `mcp.call` (above).
- `mcp.file { req, id, off, b64, last, size, name, resolved, folder? }` or
  `mcp.file { req, id, error, detail?, size?, name?, resolved?, folder? }`
  (answers to `mcp.need`).
- `chat.bundle`, `chat.patch`, `chat.files` (answers to chat.pull).
- `chat.preview` (answer to chat.pull with `preview: true`; see "Bringing
  work back: look, choose, cancel").
- In hello: `chats: [{ chat, running:bool, outBytes }]`.

A chat keeps running on the PC when the link drops; stdin sent meanwhile is
queued on the server and delivered on reconnect; the server shows the chat
as "PC offline". A chat whose PC stays away 30 minutes is shown as ended.

## Changes coming back

At each turn end (and on "Bring changes back"), the server sends `chat.pull`
and applies the answer in a worktree of the server's project:
`<data>/workers/worktrees/<project>/<chat>` on branch `pc/<worker>/<chat>`,
created from `base`: git bundle fetched and the branch reset to its head,
then the patch applied (uncommitted work stays uncommitted there). Copy
source: the files written into that worktree (or, project without git,
`<project>/.crundi/pc-changes/<chat>/`, with `removed.txt` listing the files
the PC removed: written only when there is at least one, and an old one is
deleted by a pull that removes nothing). The owner merges as with factory
runs. Nothing writes into the server's main checkout.

While a pull arrives its pieces are kept in the server's own folder,
`<data>/workers/pull-tmp/<chat>-<req>.bundle|.patch|.tar` (and
`<chat>-apply-<id>.patch` while a patch is applied), never in the shared
temp folder. A clean stop and every end of a pull remove them. A server
that is killed mid-pull leaves them: they go when that chat's next pull
starts, and the whole folder is emptied when the server starts.

A pull into the chat's own place leaves the caches on the PC, and whatever
the owner unticked for that chat: see the next section. A factory run's pull
(`intoWorktree`) is never filtered.

## Bringing work back: look, choose, cancel (worker cap `pull-preview`, server capability `pc-pull`)

"Bring changes back" used to send everything, in one request that answered
when it was over: caches and installers came along, nothing said how far it
was, nothing could stop it, and a client that gave up waiting showed a failure
while the server carried on and succeeded. Now the owner looks first, chooses
what stays on the PC, and the pull runs in the background with progress and
Cancel. A worker that can do its part lists `pull-preview` in its hello caps;
a server that offers the owner API lists `pc-pull` in its capabilities.

**The one list of caches** is `CACHE_DIRS` in worker/src/bring.rs: a folder
with one of these names, at any depth, is a cache: `__pycache__`,
`node_modules`, `target`, `build`, `dist`, `out`, `.gradle`, `.venv`, `venv`,
`.cache`, `.next`, `.nuxt`, `.svelte-kit`, `.turbo`, `.parcel-cache`,
`.pytest_cache`, `.mypy_cache`, `.ruff_cache`, `.tox`, `.eggs`, and any name
ending in `.egg-info`. A file is **large** at 10 MB or more
(`PULL_LARGE_BYTES` in src/workers-chats.js; the server marks it, the worker
only gives sizes). Paths are relative to the chat's folder with `/` between
parts; a folder is written with a trailing `/` and stands for everything
under it.

**Only a file the PC made can be a cache.** A file the project has is the
project's work wherever it lies: in a git chat a file git tracks (any status
but `??`), in a copy chat a file that came with the copy. An edit to
`build/installer.nsh` or `dist/bundle.js` is listed as a file, ticked, and is
never left by `leaveCaches`; it stays only if the owner unticked it. The
cache row of that folder holds the untracked files beside it.

**One rule for a copy chat** (a project without git, or one without a
remote): what the server sends is the project's own, and the server does
not send folders that are made again from the source. So the copy leaves
out every name on the cache list that is never source (`COPY_NEVER_SOURCE`
above: all of the cache list except the names below), nothing in such a
folder on the PC can have come with the copy, and a file there is always
the PC's own: one unticked cache row. Two names on the cache list can be
source and ARE copied: `out` and `*.egg-info`. For those "came with the
copy means the project's own" decides: a file the copy brought is a row of
its own and comes back when edited; a file the PC made beside it is cache.

### Server -> worker

- `chat.pull { ..., preview: true }`: do not send the work, say what a pull
  would bring. Answer: `chat.preview` (below). `base`, `have` as for a pull.
- `chat.pull { ..., leave: [paths], take: [paths], leaveCaches: bool }`: send
  the work except what stays behind: a path `leave` covers, and, with
  `leaveCaches`, anything inside a cache folder that `take` does not cover.
  Commits always come whole (a commit cannot be had in part); the filter
  applies to uncommitted and untracked files (git) and to changed and
  removed files (copy: a removal `leave` covers is not in `removed`, so the
  server keeps its file). `leaveCaches` never covers a file the project has
  (see above); `leave` covers any file. What stays behind is not touched on
  the PC: it is still changed there and shows again in the next preview.
  With none of the three fields the worker sends everything, as before.
  Git: an untracked file that stays is simply not added for the diff; only
  TRACKED files that stay are named to `git diff` (`:(exclude,literal)<path>`).
  When those would not fit a command line (24,000 characters of pathspecs,
  `PATHSPEC_BUDGET`; Windows allows 32,767 for the whole line), the worker
  names the files that DO come instead (`:(literal)<path>`), over as many
  `git diff` calls as it takes, and joins their output: nothing is dropped
  and nothing left behind is sent, however long the lists are.
- `chat.pullCancel { chat, req }`: stop sending that pull. The worker stops
  between pieces, removes its temp files, and sends nothing more for the req
  (no error either).

### Worker -> server

- `chat.preview { chat, req, source, commits, rows, more, files, bytes }` or
  `chat.preview { chat, req, error }`.
  - `commits`: git: `{ count, bytes }` (commits the server does not have,
    `have` taken into account; `bytes` is their size in the PC's object
    store, null when git cannot say); `null` for a copy chat.
  - `rows`: `[{ path, size, status }]` with status `added` | `changed` |
    `removed`, sorted by path. A cache folder is ONE row
    `{ path: "web/node_modules/", dir: true, cache: true, files, size, status }`
    however many files it holds. Git: `git status` entry by entry (untracked
    files one by one, ignored files never); copy: the files changed since the
    copy, and the ones removed.
  - Capped: at most 1000 rows. Over that, a top-level folder with more than
    20 files becomes one row (`dir: true`, `files`, `size`), and whatever
    still does not fit is summed in `more { files, bytes }` (those files come
    with the pull; they cannot be unticked one by one).
  - `files`, `bytes`: everything, rows and `more` together.
- The pieces of a pull (`chat.bundle`, `chat.patch`, `chat.files`) carry
  `total` (bytes of the whole transfer: bundle plus patch, or the tar) and
  `count` (files in it, commits not counted), so the server can say "3.4 MB
  of 12 MB, 12 files". An older server ignores them.

### The server: what it remembers and what each pull does

- The choice is kept per chat (`pullChoice { leave, take }` in the chat's
  record): what was unticked, and the caches that were ticked. The next
  preview starts from it. Entries for files that were not on the list this
  time are kept.
- The pull at a turn end and the old action `chat-pull` follow it without
  asking: `leave` and `take` as remembered, `leaveCaches: true`.
- A factory run's pull (`pullChat` with `intoWorktree`) sends none of the
  three fields and gets everything.
- A PC with nothing to bring back (it sends one empty piece) is "nothing to
  bring back": `lastPull { ok: true, nothing: true }`, no folder made, no
  log line.
- One pull per chat at a time. Cancel ends the transfer on both sides and
  removes the pieces received; the work is put in place only after all of it
  has arrived, so a cancelled pull changes nothing on the server and
  `lastPull` is left as it was. Once it is being put in place it is seen
  through.

### Owner API: POST /api/workers (capability `pc-pull`)

- `chat-pull-preview { chat }` -> `{ ok, preview }`:
  `preview { supported: true, pc, source, nothing, commits, rows, more, total { files, bytes }, largeBytes, destination, choice { leave, take } }`;
  a row is the worker's plus `large` (10 MB or more, not a cache) and
  `ticked` (caches false unless taken before; anything else true unless left
  before). `destination` is `{ kind: "branch", branch, path (the worktree), project }`
  or `{ kind: "folder", rel: ".crundi/pc-changes/<chat>/", path, project }`.
  A worker without the cap: `preview { supported: false, pc, reason, destination, choice }`
  (the screen says the PC app needs an update and offers "Bring everything
  back"). Errors: `{ ok: false, error }` (`offline: true` when the PC is
  away; no answer within 2 minutes).
- `chat-pull-start { chat, leave: [paths], take: [paths] }` (remembered for
  the chat), or `{ chat, all: true }` (everything, nothing remembered), or
  `{ chat }` (as last chosen) -> at once `{ ok, pull }`, or
  `{ ok, joined: true, pull }` when one is already running for the chat.
- `chat-pull-status { chat }` -> `{ ok, pull }`: the running one, or how the
  last one ended; `state: "idle"` with `last` (the chat's `lastPull`) when
  none was started since the server started. For a client whose request or
  connection dropped: it asks instead of calling it a failure.
- `chat-pull-cancel { chat }` -> `{ ok, pull }` (already `cancelled`), or
  `{ ok: false, error, pull }` when nothing is arriving any more.
- **A pull does not outlive the server.** A client that shows a pull as
  going (a bar) and hears nothing for a few seconds asks `chat-pull-status`.
  If the answer is `state: "idle"` (the server restarted: it knows of no
  pull), or a pull with another id that has ended, or `{ ok: false }` with a
  404 (the chat is no longer on a PC), the client ends its bar in words and
  offers to try again: "The server restarted before this finished. Nothing
  was put in place; the work is still on <PC>." (if the bar was at
  `applying`: "... while the work was being put in place. It is still on
  <PC>: bring it back again to be sure all of it is here."). It never leaves
  a bar that does not move, nor a Cancel with nothing to cancel. No answer
  at all (the connection is away) is not that: the client keeps asking (the
  Android app adds "Waiting for the server: it carries on there.").
- **A Start that got no answer** is asked about the same way, and asked
  again for as long as the status gets no answer either. A pull that is
  going is the one; so is an ended one, unless it is "the run the server
  already had": the run the status showed when the client opened its
  dialog, or one that has since ended in that dialog (after Try again). The
  client notes that id. `idle`, or only that earlier run, means the request
  never reached the server: "The server did not get the request. Nothing
  was brought back.", with Try again. Never the earlier run's result. The
  web dialog and the Android app both do this.
- A client that is not showing the dialog can still follow a pull it saw
  going (`pc.pulling` true, or a `pc-pull` event): when it ends it says the
  result's `text` and `leftText` (a failure's `error`), and on coming back
  to the front it asks the status once, with the same rule as above.
- `pull`: `{ id, chat, pc, state, startedAt, endedAt, receivedBytes, totalBytes, files, canCancel, result }`.
  `state`: `running` (arriving; `canCancel`), `applying` (all here, being
  put in place), `done`, `failed`, `cancelled`. `totalBytes` is 0 and
  `files` is -1 when the worker does not say (an older one): the bar then
  shows what has arrived, without a total. `result` at the end:
  `{ ok: true, nothing, text, files, bytes, commits, left { files, bytes } | null, leftText, destination }`
  ("Brought back 12 files, 3.4 MB, to branch pc/pc/1a2b3c4d." /
  "Left on PC: 2 files, 141 MB."), `{ ok: false, cancelled: true, text }`
  or `{ ok: false, error, text }`.
- Progress and the end go to every page and app of the owner:
  `{ type: "pc-pull", id: <chat>, pull }` on the UI websocket and the SSE
  event `pc-pull` `{ chat, pull }` on /api/events, at most four times a
  second while it arrives. The pane of a chat or a terminal on a PC carries
  `pc.pulling` (in `GET /api/ui-sessions`, in the `state` push's
  `terminals[]`, and in the chat's `meta` event): true while a pull started
  with `chat-pull-start` runs, false otherwise. The state is pushed when the
  pull starts and when it ends, not at each step of progress. A client that
  lists or opens the chat mid-pull shows it (Android: the bar reads
  "Bringing back"; web: the pane's PC chip takes its busy look, and the
  compact chat page says "bringing back from <PC>" under the title) and asks
  the status for how far it is. An older server sends no `pulling`: false.
- `chat-pull { chat }` (the old action) still answers when the pull is over.

### Older on either side

- An older worker (no `pull-preview`): no preview and no choice
  (`supported: false`); `chat-pull-start` sends the old `chat.pull`, so
  everything comes; the pull is still in the background, with what has
  arrived as its progress. It cannot be told to stop: Cancel drops the pieces
  on the server and ignores what still arrives.
- A newer worker with an older server is asked nothing new and sends
  everything; the extra `total` and `count` on its pieces are ignored.
- An older client uses `chat-pull` and gets the caches left behind, which is
  what the automatic pull does.

## Settled while building phase 4 (server side)

- Preparing a chat's folder: `chat.need {chat, kind:"bundle", have, haves?, full?}` is
  answered with `chat.bundle {chat, seq, b64, last}` and `chat.manifest
  {chat, files}` with `chat.files {chat, seq, b64, last, removed}`, both
  WITHOUT `req` (pull answers carry `req`; direction tells them apart), served
  exactly as for a job (the bundle for the chat's commit, the copies.json rule). Asked in job
  words (`job.need` / `job.manifest`, job = the chat id), answered in job words.
- `chat.in` is held until `chat.started` (and while the PC is away), then
  sent in order. `chat.attach` is sent for every chat listed in hello that is
  still open here; a listed chat this server is not running gets
  `chat.kill {signal:"SIGTERM"}`; an open chat missing from hello has ended.
- `chat.refused` and `chat.exit {error}` show their text in the chat.
- `mcp.list` / `mcp.call` are answered only for a chat open here on that
  same PC. The list is an owner chat's (a factory run's chat: the run tools)
  without `syntax_check` (the files are on the PC); a call runs as
  /api/mcp/call with the chat's own project, session id and chat token.
- A pull that fails on the PC says so with `error` on `chat.patch` (git) or
  the last `chat.files` (copy); nothing arriving for 10 minutes: it fails.
- A pull survives a short drop: when the PC's link drops mid-pull, the
  server waits up to 2 minutes for it to come back and sends `chat.pull`
  again with a new `req` (pieces of the cut-off try are ignored), at most 4
  tries. A pull asked while the PC is away waits the same way (except
  "Bring changes back", which answers at once). When it finally fails, the
  error says where the work is on the PC (`<workDir>/<project>@<chat>`,
  branch `pc/<chat>`) and how to get it. Any message from the PC counts as a
  sign of life for the link (not only pongs), so a long transfer never
  makes it look dead.
- `mcp.list` / `mcp.call` resent with the same `req` (after a reconnect) are
  answered again from the first answer; a tool never runs twice.
- `chat.exit {unknown:true}` (the PC did not know the chat at `chat.attach`)
  ends it here; closing claude's stdin is `chat.in {chat, eof:true}`. Branch: `pc/<worker-name-slug>/<first 8 of chat>`.
- Owner HTTP: `POST /api/workers` `chat-places` (PCs a new chat may run on:
  online, chats allowed, claude found), `chat-pull {chat}` (Bring changes
  back: `{ok, head, branch, worktree}`), `chat-info {chat}`. Chat creation
  (`/api/ui-sessions/create`) takes `where: "worker:<id>"`; a session lists
  `where` and `pc: {name, online, branch, worktree}`.

## Files a tool call names (cap `mcp-files`)

A chat on a PC gives a tool a path (`show_image`, `show_file`, ...). The file
is on the PC; the tool runs on the server. Run as it was, the call opened that
path on the SERVER's disk: nothing there, or a different file with that name.

Which tools read a file by path is ONE table on the server,
`PATH_TOOLS` in src/mcp-tools.js: `show_image`, `show_video`, `show_audio`,
`show_file`, `send_photo_to_user`, `send_file_to_user`, `media_add_path`,
`skill_install` (`path`, and `paths` for the show tools: strings or
`{ path, caption }`). Each entry names the tool's own size limit and what
becomes of the copy. The worker does not know the table: it answers the
server's request for a path, so a tool added to the table needs no worker
update.

For a call to one of them from a PC chat, before the tool runs:

1. The server asks for each path in turn:
   `mcp.need { req, chat, id, path, from, max, folder?, folderMax? }`.
   `req` is the call's; `id` numbers the path within it; `max` is the tool's
   limit in bytes; `folder: true` (only `skill_install`) says a folder will
   do, at most `folderMax` bytes of files; `from` is the byte the server
   already has.
2. The worker answers ONLY for a call its own relay for that chat is making
   right now (`req` is one of its unanswered `mcp.call`s for `chat`) and only
   for a path that call's arguments name (the exact string). Anything else:
   `error: "not-named"`. A relative path is in the chat's folder on the PC.
3. It looks before it sends: not there -> `error: "missing"`; cannot be
   opened -> `"unreadable"` with `detail` ("permission denied"); a folder
   where a file is wanted -> `"folder"`; larger than `max` (or the folder's
   files than `folderMax`) -> `"too-large"` with `size`. Nothing of a file
   over the limit is sent.
4. Otherwise pieces of 256 KB, in order, each awaited on the link (its
   backpressure): `mcp.file { req, id, off, b64, last, size, name, resolved,
   folder? }`. `name` is the file's own name on the PC, `resolved` its full
   path there. A folder goes as a tar of what is in it (`folder: true`).
5. The server writes them into the chat's media area,
   `chat-media/<chat>/pc/<16 hex>/<name>` (a folder unpacked under its name),
   puts that path in place of the argument, and runs the tool. The person
   sees the file's own name everywhere, because the copy has it. For a PC
   chat the server opens no path from the arguments on its own disk: a path
   either arrived this way or the call fails.

A piece with an `off` the server already has is dropped; one further on
makes it ask again from what it has. If the link drops mid-file the worker
sends its unanswered `mcp.call` again on the new link (same `req`, as
always); the tool is still not run twice, and the server sends `mcp.need`
again with `from` at the byte it has. While pieces of a call's file are
leaving, the worker does not time the call out.

Errors name the file and the PC: "<path> does not exist on <PC>.", "<path>
could not be read on <PC>: permission denied", "<path> is a folder on <PC>,
not a file.", "<path> is empty on <PC>." (for the tools that refuse an empty
file themselves: the show tools and send_photo_to_user; checked on the server
when the file has arrived, so it holds for any worker); too large is said in
the tool's own words. One bad path of several fails the call ("Item 2: ...")
and nothing of it is kept. An error from the tool itself that names its input
is given with the PC's path in place of the copy's: no error shows where the
server keeps the copy.

A folder's limit (`folderMax`) is on the sum of its files, which the PC
checks before sending. The tar that carries them is larger (a header and
padding per file), so the server takes up to 16 MB more than `folderMax` of
tar, then measures the files once unpacked and refuses a folder over the
limit whatever the PC said.

While a file of 20 MB or more is arriving, the chat says so in one line,
rewritten about once a second and removed when the file is here: "Sending
<name> from <PC>: 300 of 2,048 MB" (the same notice line a project copy uses;
no client change).

What becomes of a copy: a tool that takes its own (pictures, video, audio,
the media library, a skill, a photo for the inbox) leaves nothing behind when
the call ends. `show_file` keeps a reference, so its copy stays in the chat's
media folder and goes with it. `send_file_to_user` hands out a half-hour
link, so its copy goes 40 minutes later. A copy nothing refers to, and whose
newest file (or the `.part` of one still arriving) was last written over an
hour ago, is removed (after each such call, and by the media sweep): an
upload that takes hours is not tidied away while pieces still come. One
chat's copies may take at most 4 GB; past that the oldest offered files go
(never one that is still arriving), and their download says the file is no
longer there.

A worker without the cap cannot send files: the call fails with "<tool> needs
the worker on <PC> to be updated: it cannot send files from the PC yet.", the
tool is not run, and the server's file at that path is never used instead. A
newer worker with an older server is asked nothing (the old behaviour).

Tools that hand BACK a path on the server, or work in the server's copy of
the project, are the next part.

## Files a tool gives a chat on a PC (caps `mcp-give`, `widget-files`)

The other way round. The tool runs on the server, so an answer that names a
file names one on the SERVER's disk, and the chat's own file tools run on the
PC. Every answer to a chat on a PC goes through one function on the server
(`resultForPc` in src/workers-chats.js), and none leaves it naming a place on
the server:

| Tool | Before | Now, in a chat on a PC |
|---|---|---|
| `media_get` | `item.path` in the server's media store | the file is sent to the PC; `item.path` is where it is THERE, `item.onPc` the PC's name. It cannot go (too large, no room, old worker): `{ ok: false, error }` in plain words, no path |
| `media_list` | `items[].path`, each on the server | no `path`; `note` says `media_get` brings one file to this PC. Nothing is copied for a list |
| `media_add_path` | `item.path` of the copy the server made | no `path` (the file on the PC stays where it is) |
| `worker_run`, `worker_job` | `artifacts.path` (the server's `<job>.tar.gz`), `log` (a file on the server) | the artifacts file is sent to the PC and `artifacts.path` is where it is there (`artifacts.onPc`); when it cannot go the job's answer still stands, with `artifacts.notBrought` saying why and no path. `log` is left out (`tail`, and action `log`, give its text). The same for the job inside an answer (action `cancel` answers `{ ok, job }`) |
| `skill_get`, `skill_list` | the skill's folder, the scopes' folders | left out (a skill's files are read with `skill_get` and a relative `path`, as before) |
| `list_services` | `projectPath` of a stopped service | left out |
| `widget_open`, `widget_get`, `widget_render`, `widget_scope` | read and wrote the server's `.crundi/widgets/<id>/`, and named it | the PC's `.crundi/widgets/<id>/` is brought up first (below); `sourceDir` and the texts name the folder as the chat has it; `next` says where to write the files on the PC and when they are used (nothing reloads on save there) |
| `widget_set_data`, `widget_close`, `widget_rollback` | no path | as before; a rollback says the PC's own files are not rolled back |
| any other | whatever its answer said | a path inside the chat's project is named relative to the chat's folder; a path in the server's data folder becomes "(a file on the server)" and the server logs which tool said it |

Run on the server by design, and unchanged: `register_service` (its `cwd` and
command are the server's), `secret_run`, `request_owner_command`,
`schedule_add` / `schedule_update` (an action runs on the server), and
`syntax_check`, which a chat on a PC is not offered.

### A file sent to the PC (`mcp-give`)

After the tool has run and before its answer is sent:

1. The server checks the file's size against its own limit
   (`PC_GIVE_LIMITS`: 2 GB for a media file and for a job's artifacts). Over
   it: a plain error, and nothing is sent, not even an offer.
2. `mcp.give { req, chat, id, slot, name, size }` (server -> worker): `req`
   is the call's, `id` counts the files of one answer, `slot` is 16 hex
   digits the server chose.
3. `mcp.take { req, id, from }` (worker -> server): from which byte it wants
   it (0, or what it already has of the same `slot`, `name` and `size`). Or
   `mcp.take { req, id, error, detail }`: `not-waiting` (no call of that chat
   is waiting on this `req`), `too-large` (over the worker's own 4 GB),
   `no-room` (the disk would be left with under 256 MB), `bad-name`,
   `unwritable`.
4. `mcp.part { req, id, off, b64, last }` (server -> worker), 256 KB a piece.
   A piece from further on than the next byte is answered with `mcp.take`
   again; one the worker has is dropped. Every piece written is answered with
   `mcp.got { req, id, received }` (worker -> server), and the server sends no
   more than 4 MB past the last `received` (nor faster than the link takes
   them): the PC's disk sets the pace, so a slow disk on a fast link never
   has more than that of a file waiting in the worker's memory. The worker
   writes off its async threads.
5. `mcp.kept { req, id, path }` (worker -> server) when the last piece is in
   and the length is what was said: `path` is the file on the PC. Or
   `mcp.kept { req, id, error, detail }` (`incomplete`, `unwritable`).
6. Only then is `mcp.result` sent, with that path in the answer.

The worker answers for ONE thing only, as with `mcp.need`: a call its own
relay is waiting on right now, for that chat. The file lands in
`<workDir>/.crundi-chats/<chat>.files/<slot>/<name>`: beside the chat's
folder, not in it, so it is never part of the chat's work (a pull does not
bring it, a cleanup does not count it as work that was not brought back).
`slot` must be hex and `name` is cut down to one plain file name on the
worker, so whatever the server says the file is written in that folder. A
file that is not whole when the call is answered is removed.

A link that drops: the worker sends its unanswered `mcp.call` again with the
same `req`; the tool is not run again; the server offers the same file again
and the worker says from which byte. A file brought once to a chat on a PC is
not SENT again while it is unchanged on the server, but the answer is never
given from the server's memory: the file is offered again to the slot it went
to, and a worker that still holds `<slot>/<name>` with that length answers
`mcp.kept` at once. One that does not (the file was removed there, the chat
came back on another PC) answers `mcp.take`, and it is sent anew. What the
server remembers is the slot, by PC and chat. A file
over 20 MB says how far it is in the chat ("Sending <name> to <PC>: x of y"),
as one coming from a PC does. Nothing for 10 minutes: the call fails.

In the storage report the files are counted with the chat's copy (`bytes`,
`files`, and `given`: how much of it they are); they are removed with it. For
a chat whose folder is already gone they are the line `temp:given`.

### A widget's folder (`widget-files`)

A widget's files are `.crundi/widgets/<id>/` at the top of the project. The
chat edits that folder in ITS folder on the PC. Before `widget_open`,
`widget_get`, `widget_render` or `widget_scope` runs, the server asks for it
with `mcp.need { path: "[../]*.crundi/widgets/<id>", folder: true }`. No
argument of the call spells that path out, so a worker with the cap answers
it for a `widget_*` call whose `id` is that widget's, and for nothing else of
such a call; the path must stay inside the work folder. What comes is laid
over the server's source, at most 500 files and 20 MB: files replace files,
and a file that chat brought before and no longer has is removed from the
widget too (the answer names what went in `removedWithPc`). The rule for a
removal is narrow, so that a widget never loses a file it was given:

- The server keeps, beside the widget's state, what each chat's PC has
  brought: by chat (and by the life of its folder there: a folder a cleanup
  removed and the PC made again was not emptied by the chat), each path with
  a hash of the file. The list is what that PC has NOW.
- A file goes only when that chat brought it, the PC's folder no longer has
  it, and the copy on the server is STILL the one it brought (the same
  hash). A file the server was given since (the html of a call, a rollback,
  the copy back from global) has another hash: it stays, and is off the list.
- A folder that is not on the PC at all (`missing`) is the same as an empty
  one: what that chat brought, and the server still has unchanged, goes, and
  the answer says so. Another chat, whose PC never had the folder, removes
  nothing.
- What the server made itself (a starter, a manifest a call carried) and
  what another chat brought is never removed that way.

- `widget_open` that gives `html`, `manifest` or a fixture for a file the
  PC's folder holds (`index.html`, `widget.json`, `fixtures/<name>.json`) is
  refused with nothing changed: the folder is what the widget is built from
  in that chat, and its file would replace what the call gave at the next
  widget call. The answer says to edit the file there, or to remove it first.

- The PC has no such folder (`missing`): the tool runs on what the call
  carries and what the server has (less what that chat brought before, see
  above), and says so.
- The folder cannot be brought (too large, unreadable): the tool is NOT run,
  never on the server's copy instead.
- A file, sqlite or command source reads the server's project folder and
  runs there, between calls too: the answer says so, and that pushed data
  (`widget_set_data`) is what reaches a widget from a PC.
- A global widget's files are in the server's own data, in no project
  folder: the PC is not asked for a folder, none is laid over it, no folder is
  named, and one note says so (it is changed by what a call carries).
  `widget_scope` to global brings the PC's folder up once more for that call;
  back to the project, the answer says the PC's files are laid over it again
  at the next widget call.

### Older on either side

- A worker without `mcp-give`: `media_get` answers "media_get needs the worker
  on <PC> to be updated: it cannot take files from the server yet. Nothing was
  sent, and no path on the server is given in its place."; a job's answer says
  the same in `artifacts.notBrought`. It is never sent `mcp.give`.
- A worker without `widget-files`: nothing in the PC's folder is read; the
  answer says the worker needs updating and that a widget is then what its
  calls carry (`html`, `manifest`, `fixtures`, pushed data). No folder is named.
- A newer worker with an older server is offered nothing and asked for no
  widget folder: the old behaviour.

## Phase 5: factory steps on a PC

- factory-model: `runsOn` ('' = server, or a worker id or name) on a roster
  member, and on a step node as an override; validation warns (not fails) on
  an unknown worker.
- The runner spawns that person's chat with `where: 'worker:<id>'` in a PC
  copy of the run's worktree (git: the run's branch, commits from the server's
  worktree via the bundle path; base = the run's head at step start).
- PC goes offline: event `worker-offline {worker, employees}`; those steps
  are held (like pauseHeld), their seats released; the Manager on that PC
  pauses the whole run (`by:'worker'`). A chat that ended because its PC went
  away is held, not escalated. `worker-online` resumes them (recovery prompt,
  `--resume` on the PC).
- A chat on a PC that ends with a reason while its PC is online (the PC
  refused it, its folder could not be prepared, it no longer had the chat):
  the escalation to the Manager carries the reason, read with
  `workersApi.chatEnd(chatId) -> { reason, started } | null`. Never started:
  "<name>'s step could not start on <pc>: <reason>"; started: "<name>'s
  session on <pc> ended in the middle of a step: <reason>". Only the reason's
  first line (a refusal carries the PC's log tail after it). Without a reason
  it stays "<name>'s session ended unexpectedly in the middle of a step."
- At handoff the runner pulls the PC's work into the run's worktree BEFORE
  accepting the handoff (chat.pull; git: fetch the bundle onto the run
  branch, apply the patch, commit it as the step's work).
- factory_status shows where each person runs and which PCs are offline.

# Terminal mode on a PC

Claude in Terminal mode (a real terminal, claude-terminals.js) can run on a
PC too, through the chat messages:
- `chat.spawn { ..., pty: { cols, rows } }`: start `claude <args>` in a
  pseudo-terminal (portable-pty) instead of pipes, same folder preparation,
  same MCP config (the worker is the MCP server), same env. Its output is
  `chat.out { stream:"stdout", off, b64 }` (the terminal's bytes), spooled
  and resumable with `chat.attach` like a chat; `chat.in` is keystrokes.
- `chat.resize { chat, cols, rows }` resizes it.
- `chat.kill` ends it; `chat.exit` when claude exits.
- Pull-back of its changes as for chats (chat.pull).
The server's lifecycle hooks (CRUNDI_TERMINAL_ID posting to the loopback
API) do not reach from a PC; a PC terminal's status comes from its output
and exit only.

## Settled while building terminal mode (server side)

- `chat.spawn { ..., pty, command: "shell" }` (optional, only with `pty`):
  the user's login shell instead of claude (Windows: pwsh, else powershell,
  else cmd; macOS/Linux: $SHELL as a login shell, else /bin/sh), in the same
  prepared folder, with the same env; `args` is empty. It is an Empty Shell
  pane on that PC: resumable with `chat.attach`, pulled back with `chat.pull`.
  A worker that does not know `command` must refuse it (`chat.refused`),
  never start claude instead.
- As built on the worker (worker/src/chats.rs, update.rs, lock.rs):
  `chat.spawn` with `pty` -> `chat.started` carries `terminal:true`;
  `command:"shell"` runs the login shell (no claude, no MCP config, no resume
  handling) and is a pty even without `pty` (80x24); its `chat.started`
  carries `shell:true, terminal:true`. `hello.chats` entries for running
  terminals carry `terminal:true`. In terminal mode `chat.in` bytes are
  keystrokes, `chat.in {eof:true}` is ignored, `chat.kill {signal:"SIGINT"}`
  sends Ctrl-C; `chat.exit` after a signal is code 128+n with `signal`.
- Copy-source chats run in `<project>@copy-<chat>`, seeded from
  `<project>@copy`; the first `chat.manifest` already lists the seeded files,
  and the server serves the copy diff against it as usual.
- `chat.notice` comes BEFORE `chat.started` when `resumeSessionId` has no
  transcript on the PC (the worker then dropped `--resume/-r <id>`,
  `--continue/-c` and `--fork-session`).
- Embedded status may be `{"event":"status","state":"conflict","detail":"..."}`
  (another worker on this PC holds the lock); the PC client's Settings says
  "Another worker on this PC is connected".
- `chat.notice { chat, text }` (worker -> server): something about the chat
  that is not an error, e.g. "This PC did not have that conversation;
  starting a new one" when `--resume` names a session the PC lacks (the
  worker drops `--resume <id>` and starts fresh). Shown as a notice line in a
  chat and in a PC terminal's bar (and as a dim line in its screen); nothing
  else changes.
- Server side, a terminal on a PC is created with
  `POST /api/terminals/create { project, where:"worker:<id>", shell?, ... }`
  (owner only). Its list entry has `where`, `pc: {where, name, online, branch,
  worktree}` and `notice`. No .mcp.json or hooks are written for it; its
  working/idle state comes from its output (quiet 4 s = idle) and its exit.
  Bring changes back: `POST /api/workers {action:"chat-pull", chat:<terminal id>}`.

## Worker updates

- `welcome` may carry `update: { version, url, sigUrl }` when the worker's
  `hello.version` differs from the server's version and its kind is `tray`
  or `headless` (`electron` / `native` update with their app). `url` is
  `https://github.com/TheRealFaruhaan/crundi/releases/download/v<V>/crundi-worker-<V>-<label>[.exe]`
  with label `windows-x64` (.exe) | `linux-x64` | `linux-x64-headless` (kind
  headless on linux) | `macos-arm64`, from `info.os` / `info.arch`;
  `sigUrl` = url + `.sig`. Sent only for a published release version
  (`X.Y.Z` or `X.Y.Z-dev.N`) and not when the server has
  `CRUNDI_NO_WORKER_UPDATE` set. The worker applies it when the version
  differs from its own and the PC is idle (checked every 5 s): https only, at
  most 100 MB, the signature raw 64 bytes or base64. Failure: `log
  {level:"error", text:"update: ..."}`, not retried that session; success
  logs "updated to X; restarting" and it reconnects as the new version.
  Embedded workers ignore it.
- The Workers list gives each worker `updates: "self" | "app"`.

## Factory steps: a PC away too long

- Factory setting `workerOfflineMinutes` (default 30, 0 = wait forever).
  When a PC holding a run's steps has been offline that long, the owner is
  notified once, and the run lists it in `pcsAway: [{ workerId, worker,
  since, minutes, overdue, employees }]`. `POST /api/factory-runs
  {action:"moveToServer", id, worker?}` (or factory_control action
  `move-to-server` from the Manager on the person's word) re-runs those steps
  on the server from the run's worktree with a recovery prompt; the people
  moved stay on the server for the rest of the run.
- Before each Manager step on a PC the runner pulls its work into the run's
  worktree; if the run's branch moved on since the Manager's PC copy was
  made, its PC chat is restarted from the run's head (`--resume` keeps the
  conversation), so later pulls fast-forward.

# Keeping a live chat's folder up to date (chat.sync)

A chat on a PC keeps its folder (`<project>@<chat>`, branch `pc/<chat>`) and
its build caches for its whole life. A factory step that reuses a live chat
(the Manager always; anyone a run hands steps to on one token) must first
see what others committed on the server since. Before each such step the
runner brings the person's work back (pullChat, committed into the run),
and if the run's head moved past their copy, the server sends:

- `chat.sync { chat, req, git: { url, branch, commit } }` (caps: worker
  `chat-sync`). The PC gets `commit` (origin, else `chat.need` -> `chat.bundle`
  without req, as at spawn), then: HEAD == commit: nothing; clean and HEAD
  is an ancestor: `git merge --ff-only`; otherwise `git stash push -u`
  (a backup; the work is already on the server) and `git reset --hard`.
  Never `git clean` (build caches stay). claude keeps running.
- `chat.synced { chat, req, ok, head, ffwd, stashed, error? }`.

A worker without `chat-sync`, or a failed sync: the runner starts a fresh
chat from the run's head (the conversation carries on with --resume), so a
step never runs on a stale folder. Journal: `worker-resync {head, inPlace}`.

# What Crundi keeps on a PC, and cleaning it up (worker cap `storage`, server capability `worker-storage`)

A PC fills up: every chat gets a folder (a worktree or a copy), every project
a shared clone or a jobs' copy, builds leave caches, and pulls and uploads
leave pieces. The owner can ask a PC what it holds for Crundi and have chosen
parts removed. This section is the worker's and the server's side; the
screens come later and use only the owner API below.

Code: `worker/src/storage.rs` (the report and the cleanup),
`src/workers-storage.js` (the server's half), tests in
`worker/tests/storage.rs`, `scripts/test-workers-storage.mjs` and
`scripts/test-workers-real.mjs`.

## What is measured

Only what Crundi made, in the worker's work folder, found by the NAMES the
worker itself gives folders. Nothing is measured outside it, and no path ever
comes from the server.

| Copy | Folder | id |
|---|---|---|
| a git project's shared clone (jobs run in it; git chats are worktrees of it) | `<project>` (has `.git`) | `clone:<project>` |
| the jobs' copy of a project without git | `<project>@copy` | `jobs:<project>` |
| a git chat's worktree | `<project>@<chat>` | `chat:<chat>` |
| a copy chat's folder | `<project>@copy-<chat>` | `chat:<chat>` |

Files the server sent a chat (cap `mcp-give`: `.crundi-chats/<chat>.files/`)
are counted with that chat's copy and go with it; `given` on its row says how
many of its bytes they are. They are never work.

A top-level entry that is a link, or whose name is none of these, is not
Crundi's: not listed, not measured, never removed. Update downloads are
written beside the program, not in the work folder, and the worker removes
them itself; the worker keeps no log file. Neither is in the report.

The worker's own files are lines of their own (`temp`):

| id | What |
|---|---|
| `temp:pieces` | bundles and tars of pulls and uploads (`.crundi-chats/*.bundle`, `*.tar`, `*.paths`, `up-*.tar`) |
| `temp:spools` | output spools and tool settings of chats that have ended |
| `temp:records` | records of chats whose folder is gone |
| `temp:jobs` | logs, results and received files of jobs that have ended (`.crundi-jobs/`) |

Sizes are FILE LENGTHS (`sizes: "length"`), not disk blocks: a sparse file
counts its full length, and the figure is the same on every file system. A
link is never followed (on Windows: a junction or any other reparse point);
it is not counted either. `cacheBytes` is the part that can be made again:
the folders `worker/src/bring.rs` knows as caches (`node_modules`, `target`,
`.venv`, ..., and `*.egg-info`), unless the project itself owns files there
(git tracks something under it, or the copy began with files under it).

The scan runs off the link's loop (a blocking thread), one at a time per PC,
and is bounded: 400,000 entries or 20 seconds, whichever comes first. A scan
that stops early says `partial: true`, on the report and on each copy it
could not finish; such a copy's work is `unknown`.

## In use, and work that was not brought back

**In use** (worker): the copy's chat is running or being prepared; a pull of
it is being sent; a job has claimed the folder; an open terminal's folder is
inside it; or (the shared clone) a running git chat is a worktree of it. A
cleanup asks this afresh for every copy, just before it removes it. The
server adds what only it knows: the chat is live on its own record, a
factory run that is alive holds the chat (a step that is parked or waits for
its PC included: the run's record is asked, not only the open chats), its
work is being brought back, or a job of that project is running there.

**Work** (worker; `yes`, `no`, `unknown`; unknown counts as "may hold work").
File dates alone never decide it. What decides is the STATE of the folder: a
print over every file and link outside the caches (its path, its length,
its change time and, on unix, its mode, which is where git keeps "may be
run"). Two states are the same only when no such file was added, removed,
renamed, written or given another mode; a file that arrives with an old
date, a deletion and a rename all change it. (The one thing it cannot see is
a file rewritten with the same length and the same change time.)

- The worker notes the state (`.crundi-chats/<chat>.pulled.json`: the print,
  the commit, how many chosen paths stayed on the PC) when it makes the
  folder from what the server has, and again each time the SERVER says it
  has taken a pull in (`chat.pulled`, below). "Sent" is not "brought back":
  a pull the server could not put in place, one that was called off, and one
  lost on the way leave the note as it was.
- A chat's folder is `no` when it is in exactly the noted state (the same
  commit for a git chat) and nothing was left behind by choice; otherwise
  `yes`.
- A cache folder is one with a cache name (`worker/src/bring.rs`) that the
  project has no file in. A cache-named folder the project does have files
  in (git tracks something under it, or it came with the copy) is the
  project's: its files are work like any other, and it is never cleared.
  What git ignores and is there when a pull is taken in is part of the
  noted state: a pull never brings it, and it is not counted as work.
- With no note (a chat made by an older PC app): a git chat still at the
  commit it began at with a clean `git status` (untracked caches aside) is
  `no`; a copy chat is `no` when its files are exactly those it began with
  (none added, none gone, none of another length or written since, and the
  same content: a file of the same length is compared by its hash, read
  again only when the worker has no hash of it as it is now, and for at
  most 256 MB in one copy, beyond which the answer is `unknown`).
- The shared clone: git is asked. Changed or new files in the clone itself
  are `yes`; in a clone made without a checkout (a project only chats use:
  its folder holds nothing but `.git`, and git lists every file as removed)
  a file that is merely gone is passed over; a change or a new file that
  was staged there still counts. A stash is `yes`, unless it is one of the
  worker's own (`crundi-sync <req>`, what a `chat.sync` set aside: work the
  server already has). Commits that neither GitHub nor the server gave it
  are `yes` too, on its HEAD or on any branch on the PC. That includes a
  branch someone made in a chat's folder and left again: the chat's folder
  is then as the server has it and may go, and the commits stay in the
  clone, which needs a confirmation. The branch of a chat that still has its
  folder (`pc/<chat>`) is judged with that chat; one whose chat's folder is
  gone (removed by hand, not by a cleanup, which deletes the branch with it)
  or that was made by hand under such a name counts in the clone.
- The jobs' copy: the worker notes its state each time the server has
  brought it up to date; `yes` when a job or a terminal made or changed
  files there since, `unknown` when there is no such note.
- `unknown` when git cannot be asked or takes more than 5 seconds, when
  nothing says what the folder began with, or when the scan was partial.

The server then corrects what the PC cannot know: a chat it has no record of
is `known: false` and `work: "unknown"`; a copy the PC calls `no` whose last
pull the server could NOT take in (`lastPull.ok === false`) is `yes`. The
same holds in a cleanup, not only in the report: see `inUse`, `work` and
`known` below.


## Messages

Server -> worker (only to a worker that announced cap `storage`):

```
{ type: "storage.scan",  req }
{ type: "storage.clean", req,
  copies:  [ids],                  // remove these copies
  confirm: [ids],                  // of those, confirmed by name: work goes with them
  pulled:  [chat ids],             // chats whose work the server has
  inUse:   [copy ids],             // in use on the server's word
  work:    [chat ids],             // the server does NOT have their work
  known:   [chat ids],             // every chat the server has a record of on this PC
  stale:   { days?, over?: [chat ids] },
  caches:  { copies?: [ids], all?: true, own?: true } }
{ type: "chat.pulled", chat, req } // the server has put that pull in place
```

`chat.pulled` answers a `chat.pull` (same `req`) once its work is in a
worktree or folder on the server: the chat's own, or a factory run's. It is
what lets the worker note the folder's state as brought back.


Worker -> server:

```
{ type: "storage.report",   req, report }
{ type: "storage.progress", req, result }          // one per item, as it is done
{ type: "storage.cleaned",  req, results: [result], freed, disk: { free, total } }
{ type: "storage.busy",     req, asked }           // it could not take its turn
```

One scan or cleanup runs at a time on a PC. A second scan is answered
`storage.busy` at once. A cleanup asked for while a scan runs takes its turn
after it (a scan is bounded, so the wait is: 30 seconds at most, then
`storage.busy`).

The report:

```
{ at, tookMs, sizes: "length", workDir, partial,
  disk: { free, total },           // of the disk the work folder is on
  total,                           // bytes of everything below
  copies: [ { id, kind: "chat"|"clone"|"jobs", project, source: "git"|"copy",
              folder, bytes, files, cacheBytes, caches: [paths inside it],
              usedAt, inUse, work: "yes"|"no"|"unknown",
              chat?, why?, head?, chats? (a clone: its worktree chats), partial? } ],
  temp:   [ { id, what, bytes, files } ] }
```

`usedAt` is the newest change time of a file in the copy (ms), cache folders
and git's own files aside.

A result: `{ id, action: "delete"|"caches"|"temp", ok, freed, files }`, plus
`failed` and `errors` (up to a few paths with why) when some files could not
be removed, or `refused` and `error` when nothing was touched.

## What a cleanup does

1. **Copies named** (`copies`). Each id must be one of the worker's own copies
   as it finds them now; anything else is `not-found`, whatever it looks like.
2. **Finished or stale** (`stale`): every chat copy that is not in use and
   holds no work, whose chat is in `over` (when given) and that was not used
   for `days` days (when given). Never by confirmation: what is in use is
   skipped, what holds work is refused and said.
3. **Caches** (`caches`): the cache folders inside the named copies, or inside
   every copy not in use (`all`); and with `own` the worker's own files above
   (pieces and logs only when older than 10 minutes: something under way may
   still be writing them).

Refusals (`refused`):

| Reason | When | Confirmation |
|---|---|---|
| `in-use` | a chat, a pull, a terminal or a job is using the folder, here or on the server's word (`inUse`); also for clearing its caches | never lifts it: it is ended first |
| `work` | it holds work the server does not have, by the PC's own state or on the server's word (`work`) | lifted by `confirm` naming the copy |
| `work-unknown` | it may hold work: the PC cannot tell, or the server has no record of the chat (`known`) | lifted by `confirm` naming the copy |
| `has-chats` | the shared clone, while chat worktrees made from it still exist (one the same cleanup has just removed no longer counts) | remove those first |
| `not-found` | no such copy on this PC, or the folder has gone | |

`inUse`, `work` and `known` hold for every part of a cleanup: named copies,
`stale` and caches. With "all" caches a copy in use is passed by; everywhere
else it is refused and said.

`pulled` (the server's word that it has a chat's work) lifts `work` and
`work-unknown` only for a chat the PC has no note of, which is a chat of an
older PC app, and never for one in `work`. What the PC itself saw change is
never outweighed by it.


Removing: a link is removed as a link, never followed. A file that will not
go because it is read-only (git's objects on Windows) is made writable and
tried again; one that still cannot be removed (held open) is counted in
`failed` with its path, and the rest goes on. `.git` goes last, and the
chat's records stay until the folder is gone, so a folder left half-removed
still says what it is: it stays in the report (a git chat's folder is known
by `.git` or by the chat's own record) and can be removed again. Nothing is
removed outside the work folder: the worker checks that the copy is still a
real folder directly inside it before it starts. After a git chat's folder
is gone, the clone is told (`git worktree prune`, the branch `pc/<chat>`
deleted), and the chat's records on the PC go with it.

While a chat's folder is being removed (or its caches cleared), the worker
starts no chat and no pull in it: a `chat.spawn` for it is refused ("its
folder is being removed by a cleanup") and a `chat.pull` answers with that
error. A pull that is already being sent makes the folder in use.


## The server

A copy in use is never deleted under a live process. For a copy that is
named AND confirmed, the server ends its chat first, properly (the same close
a person's "close chat" does, so the record says it ended), waits for it to
go (15 seconds at most), and only then asks the PC; the request itself has
already been answered. A copy named without confirmation is not ended: the
PC refuses it as `in-use`. A chat that a live factory run holds is never
ended by a cleanup, confirmed or not: its folder is in use until the run is
over.

With every cleanup the server sends what only it knows, read from EVERY
record of a chat on that PC (not only the newest that lists show):

- `inUse`: `chat:<id>` for a chat that is live, held by a live factory run,
  or whose work is being brought back; `clone:<project>` and
  `jobs:<project>` for a project with a job running there.
- `work`: the chats whose last pull it could not take in.
- `known`: every chat it has a record of on that PC.
- `pulled`: every chat that has ended and whose last pull, taken after it
  ended, it took in.
- `stale.over` (for `finished: true`): every chat there that has ended, is
  not parked and is not held by a live factory run.

The server's records are made to agree with the PC in three ways:

- each result of a cleanup, once, as it arrives (`storage.progress`; the
  final answer repeats them and only what is new in it is taken): a chat
  whose folder was removed gets
  `folderRemovedAt` on its record (`chat-info` shows it), `copies.json`
  forgets what was copied to that PC for the project when a copy chat's
  folder or the jobs' copy went, and the stored report drops what went. A
  result that arrives for a cleanup that was given up or replaced still
  counts;
- from every FULL report (never a partial one): a chat on record for that
  PC that is over, did run there and has no folder in the report is marked
  the same way, and one that is marked but has a folder loses the mark. A
  chat that started after the scan was asked for is left alone (the PC may
  have listed its folders before this one was made), and a chat that is
  live is never marked;
  what was copied there for a project that has neither a jobs' copy nor a
  copy chat's folder in the report is forgotten. This is what catches a cleanup whose answer never came and
  a folder someone removed on the PC by hand;
- a fresh scan follows every cleanup by itself, also one that was given up
  (the PC did not answer in time), and one that was cut off by the link
  dropping as soon as the PC is back.

The wait for a cleanup's answer (3 minutes) starts again with every result
the PC reports, so a long removal that keeps reporting is never given up.


**Starting such a chat again** makes its folder anew on the PC, from the
project as it is on the server now (the same preparation as a new chat), and
the conversation continues: Claude's transcript is kept by Claude, outside
the work folder. The chat says so once ("This chat's folder on <PC> was
removed (<day>), so it has been made again from the project as it is now.
What was brought back before is on branch <branch>.").
It is a new life of the chat there: its record starts from today's commit
with no last pull, and its work comes back to its own place (the worktree
`<chat>-2` on branch `pc/<pc>/<chat8>-2`, or `.crundi/pc-changes/<chat>-2/`
beside a project without git), so what the earlier life brought back is
never replaced by a folder that began again.

The last report of each PC is kept (`<data>/workers/storage.json`) and shown
with its time when the PC is offline.

## Owner API: POST /api/workers (capability `worker-storage`)

Owner only, like the rest of `/api/workers` (a collaborator gets 403).
`id` is the PC's id; an unknown one answers 404 "No such PC.".

`{ action: "worker-storage", id }` starts a scan and answers at once:

```
{ ok, started, worker, name, online, supported,
  report,          // the LAST report (see below), or null
  reportAt,        // when the server got it
  scan:  { req, state: "running"|"done"|"failed", startedAt, endedAt, error } | null,
  clean: { ... } | null,
  joined?, offline?, needsUpdate?, note? }
```

`started: false` with `joined: true` when a scan is already running; with
`offline: true` and `note: "<PC> is offline."` when the PC is away (the last
report is still there, with its time); with `needsUpdate: true` and
`note: "The PC app on <PC> needs an update to report and clean its storage."`
when its worker lacks cap `storage`.

`{ action: "worker-storage-status", id }` answers the same shape, without
starting anything.

`{ action: "worker-storage-clean", id, copies?, confirm?, stale?: { days?, finished? }, caches?: { copies?, all?, own? } }`
starts a cleanup and answers at once: `{ ok: true, started: true, clean, ending: [chat ids it ends first] }`.
It answers `{ ok: false, error }` when nothing was named, with `busy: true`
when a cleanup is already running there, with `offline: true` ("<PC> is
offline.") or with `needsUpdate: true` (the sentence above).

`clean` is `{ req, state, startedAt, endedAt, error, results, freed, disk?, asked }`;
each result is the worker's, with the chat's `title` and `project` added
when the server knows it.

In the report each copy also carries what only the server knows: `known`,
and for a chat `title`, `state` (`running`, `parked`, `over`, `unknown`),
`lastPull` (`{ at, ok, error? }` or null), `factory` (`{ run, name, alive }`)
when a factory run holds it, the server's `inUse`, and `work` and `why` as
corrected above. The report also carries `seenAt`.

Progress and results arrive over the live connections, as the pull's do: the
SSE event `worker-storage` and the UI websocket message
`{ type: "worker-storage", id, storage }`, where `storage` is the status
shape above. One is sent when a scan ends, for every item of a cleanup, and
when the cleanup ends.

## Older on either side

- A worker without cap `storage`: nothing is sent to it; the API answers
  with the "needs an update" sentence.
- A new worker with an older server: it is never asked, and nothing else
  changes. (It notes the state of a folder it makes; an older server never
  sends `chat.pulled`, so no pull is noted as brought back.)
- `chat.pulled` is sent only to a worker with cap `storage`.
- A client that does not find `worker-storage` in the server's capabilities
  does not offer any of this.
