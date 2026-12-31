---
name: crundi
description: How to build, run, test and ship a project on a machine running Crundi, working through the Crundi interface — using the crundi MCP tools (services, forwards, tunnels, browser, secrets, kanban, mindmap, schedules, notifications) instead of shelling out, and running dev servers on ports that are safe to take and reachable by the user. Platform-specific throughout: Linux hosts and Windows hosts differ in paths, shells, service management, port checks and which tools exist at all. Use whenever the crundi MCP server is connected — starting or exposing a dev server or long-running process, previewing work for a user who is on a phone, driving a real browser, handling credentials, or reading/writing board, mindmap or schedule state.
---

# Crundi

Crundi is a self-hosted workbench: it runs projects, background services, Claude chats
and schedules on one machine, and serves a web UI you reach from anywhere. When it
is running, Claude sessions on that machine get a `crundi` MCP server whose tools
act on the real machine.

## Establish the platform first

Crundi runs on **Linux** (usually a headless server, installed by `install.sh`,
managed by systemd) and on **Windows** (usually the desktop app, installed by the
NSIS installer, or a headless server under pm2). Paths, service commands, port
checks and *which MCP tools work at all* differ between them. Getting this wrong
wastes calls on tools that cannot work and prints paths that do not exist.

Check once, cheaply, before giving any command or path:

```bash
uname -s        # Linux → Linux host
```

```powershell
$PSVersionTable.OS    # or: [System.Environment]::OSVersion
```

If `Bash` is a normal shell with `ss`, `systemctl` and `/home`, treat it as Linux.
If paths look like `C:\Users\...` and `%APPDATA%` resolves, treat it as Windows.

Then read the matching file and follow it, not the other one:

- **Linux:** `reference/platform-linux.md`
- **Windows:** `reference/platform-windows.md`

The rest of this file is what holds on both.

## Ground rules

**Never bind Crundi's own ports.** Taking one kills or silently breaks the server
running you. Defaults, on both platforms:

| Port | Owner | Consequence of taking it |
|---|---|---|
| 443 | Crundi HTTPS (when TLS is on) | The site goes down |
| 80 | ACME + HTTP redirect | Certificate renewal stops — silently, until expiry |
| 8888 | Loopback API (`127.0.0.1`) | Every MCP call fails with "socket hang up" |
| 7480–7579 | Homepool (loopback and Docker bridge addresses): 7480 SOCKS5, 7481 HTTP proxy, 7490–7579 access keys' port blocks | Traffic meant to leave through homepool fails; a key's ports cannot open. A dev instance uses 7600–7699 |

Other work on the box takes ports too, so check before binding — the command to
check is platform-specific, see your platform file. Pick a high port (4000–9999,
excluding Crundi's: 8888 and 7480–7599) and bind to loopback unless the thing must be reachable
externally. A dev server on `0.0.0.0` on a public box is on the internet. To
publish something, use `add_forward` — never an open firewall port.

**Restarting the server ends every running chat and terminal on it**, including
other people's. Ask first; it is not a decision to make alone.

**Prefer the MCP tool over the shell.** `register_service` over a backgrounded
start command; `add_forward` over opening a port; `secret_run` over pasting a
token. The tools leave state the UI can see and the user can manage.

**Nothing here assumes a language, framework or project layout.** Find the
project's own commands — its README, build file, scripts or CI config — and run
those. This skill covers the Crundi side of the work, not how any particular
project is built.

## The MCP tools

Full catalogue with signatures and per-platform availability:
`reference/mcp-tools.md`.

### Reaching the user

`send_message_to_user`, `send_photo_to_user`, `send_file_to_user` arrive even when
nobody is watching the transcript. Use them for anything worth knowing before the
user next looks — a long job finishing, a blocker, a result they asked to be told
about. Do not narrate routine progress into them.

`alert_user` rings the person's phone. Keep it for what they must act on or
know right now (an outage, a decision that blocks a long job, a
wake-me-when-done they asked for); everything else is `send_message_to_user`.
An urgent alert waits for the answer (attended, dismissed, snoozed, or no
answer within their ring time, up to about 15 minutes) and returns it; when
there is time-sensitive work to carry on with meanwhile, call it from a
background agent.

### Showing things in the chat

A chat's transcript is text. Four tools put something else in it, drawn under the
call, and they are how anything that is not text reaches the person:

| Tool | Shows | Takes |
|---|---|---|
| `show_image` | pictures, tap to enlarge | PNG, JPEG, GIF, WebP; 10 MB each |
| `show_video` | a player with a poster frame | MP4, MOV, WebM; 250 MB each |
| `show_audio` | a player | MP3, WAV, OGG, M4A, FLAC, WebM; 60 MB each |
| `show_file` | a download card: icon, name, size, button | any file |
| `show_embed` | a live frame: a site's embed, or your own HTML | `url` (https) or `html`; see below |

Each takes `path` (one) or `paths` (up to 8, strings or `{path, caption}`) and an
optional `caption`.

Two things to hold on to:

- **What you saw, they did not.** A `browser_screenshot`, a `capture_window`, a
  `widget_render` are images only you received; the person sees the word
  "[image]". If they should see it, write it to a file and `show_image` it. The
  same goes for a path in your reply: that is a string, not a file in their hands.
- **In the chat, show; do not send.** `send_photo_to_user`, `send_file_to_user` and
  `send_message_to_user` go to Telegram. They are for someone who is NOT looking at
  the chat (a long job finishing, a blocker) or who asked for it there. When the
  person is talking to you in the chat, use the `show_*` tools: the result is
  where they are already looking.

Use them when it answers better than words: the page you just changed, a before
and after (both in `paths`), a chart, a rendered clip, a generated voice-over, an
export to take away. Give a short `caption` saying what to look at, and do not
then describe it at length.

Pictures, video and audio are copied when you call, so a file in `/tmp` or a
render folder is fine. A file offered with `show_file` is not copied: it is
downloaded as it is when they press the button, so leave it where it is.

`show_embed` is different: it takes `url` or `html` (not a path), plus optional
`title`, `caption` and `height`.

- **`url`**: paste the ordinary https link. YouTube (videos, shorts, playlists),
  Vimeo, Dailymotion, Loom, X/Twitter posts, Instagram posts and reels, TikTok,
  Facebook, Reddit, Spotify, SoundCloud, CodePen, GitHub gists and Google Maps
  embed links become their proper embeds. Any other https page is framed as it
  is, which works only if the site allows framing; many do not, so do not say
  it is visible. The person always gets an Open link.
- **`html`**: your own HTML with `<style>` and `<script>`: a working demo, an
  animation, a chart, an interactive example. A fragment is enough. It may load
  libraries from a CDN. It is sandboxed: no files, no Crundi API, nothing of the
  page around it, so put the data it needs inside it. Set `height` so it fits.

Use `show_embed` for a one-off thing to look at or play with. Build a panel
(`widget_*`) when it should stay open, update live, or read data from this
machine. Use `show_video` / `show_audio` for a media file on disk.

These tools exist only in chat (UI) mode. In a terminal session, use the `send_*`
tools.

### Long-running processes

Register them as services instead of leaving them in a foreground shell:

```
register_service { name, command, cwd, stopCommand? }   → key "alias::name"
start_service / stop_service / restart_service { key }
get_service_logs { key, lines }
list_services
```

A service survives the chat that created it and the terminal it started in. A
backgrounded shell command does not, and nothing in the UI can manage it. The
`command` itself is shell, so it is platform-specific — write it for the host you
are actually on.

### Exposing a port

- **`add_forward`** — this server answers for the port on its own certificate.
  `mode: "subdomain"` → `name.<domain>`; `mode: "path"` → `<domain>/tunnel/name/`
  (needs no DNS). The hostname is chosen and stable. **Private by default**:
  private forwards require a Crundi sign-in. Set `public: true` only for
  something with its own authentication — an OAuth callback, an app behind its
  own login.
- **`enable_tunnel`** — a Cloudflare tunnel for a local port. Hostname is not
  stable. Use when a forward will not do.

Prefer a forward to a tunnel. Both are for letting people in: to test your own
dev server you need neither (see Driving a browser).

### Driving a browser

`browser_open` → `browser_navigate` / `browser_click` / `browser_fill` /
`browser_eval` / `browser_snapshot` / `browser_console` / `browser_screenshot`.
Check what a page actually does rather than reasoning about it — especially after
a UI change. Works on both platforms (bundled headless browser, or the desktop
app's webview). Up to 5 instances per project; close them when done.

**Which browser.** Use the browser drawer first: when `browser_list` says the
drawer is available, open a tab there with `browser_drawer_open` (a new tab in
the person's drawer, `network: "client"` or `"server"`),
where the person sees what you do, unless they told you otherwise. Without one,
use `on: "server"`, a hidden browser where Crundi and you run. (`"desktop"` is a
hidden browser in the person's desktop app, on their network.)

**The mouse.** `browser_click` with a selector or visible text is the quick
way to press something. When a page needs real pointer input, use
`browser_mouse` at viewport `x`,`y` (from a screenshot, or what `browser_click`
reported): `move` to hover (menus and tooltips that open on hover), `click`,
`double_click`, `right_click` via `button: "right"`, `drag` from `x`,`y` to
`toX`,`toY` (sliders, drag-and-drop, drawing), or `down`, any number of
`move`s, then `up` to hold a button across calls. It is hit-tested like a
person's mouse, so it reaches cross-site iframes (a CodePen preview, a payment
form) and canvases that selectors cannot. In a drawer tab the person watches
your cursor do it. Release a held button when you are done.

**Dropdowns.** A mouse click on a `<select>` (`browser_mouse`, or
`browser_click` at its x,y) shows its options in the page, under it: Crundi
draws them, since the browser's own list would not stay open and no screenshot
shows it. The person sees the list and can choose, and so can you (click an
option, role `option`). Or choose directly with `browser_select`: the dropdown
by `selector` or `label`, the option by its visible text or value. A custom dropdown (not a `<select>`)
is clicked open, then its option clicked.

**Phone and tablet sizes.** `browser_resize` a drawer tab to the device's size
(390x844 iPhone, 412x915 Android, 820x1180 iPad) to see the mobile layout; the
drawer's device menu shows it as Custom. Add `browser_touch` for touch. It keeps
a desktop user agent, so for a full phone profile (user agent, pixel density)
ask the person to pick it in the drawer's device menu.

**Your dev server needs no forward.** It listens on this machine, so open
`http://127.0.0.1:<port>` directly from a drawer tab with `network: "server"`
(or `on: "server"`). Test through the person's own network (`network:
"client"`, or a forward) only when they ask for that. When the PC app runs on
this same machine (its server network reads "Server (this PC)"), client and
server are one network: there is nothing to choose between.

**The browser drawer.** In the PC client each project has a browser drawer: tabs
the person sees and uses beside the project. `browser_list` lists them
(`on: "drawer"`, key `drawer:<id>`); `browser_drawer_open` adds one
(`show: true` to bring it up). Every `browser_*` tool works on them, plus
`browser_point` / `browser_annotate` to mark the page where the person sees it
and `browser_annotations` to read what they marked (with the element under each
mark and a screenshot). A drawer tab's `network` is `"client"` (the desktop
app's network, the default) or `"server"` (this server's network, carried over
the app's connection, so `http://127.0.0.1:<port>` is your dev server even when
the app is on another machine); switch it with `browser_tab_network`.

### Secrets

```
secret_search { query }   → names, descriptions, ids. Never values. No approval.
secret_run    { command, id|name, envName?, reason }
secret_get    { id|name, reason }
```

**Prefer `secret_run`.** It binds the value to an environment variable for one
command; the value never enters the transcript, and stdout/stderr come back with
it redacted. Reach for `secret_get` only when you genuinely must know the value.

Both block until the user approves and enters that secret's PIN (~3 min timeout).
Always give a real `reason` — they read it before approving. The `command` runs in
the host's shell, so quote and reference the variable the way that shell expects.

Each secret is sealed with a key derived from its own PIN, which is never stored —
a lost PIN means delete and recreate, with no recovery. Names and descriptions are
stored in the clear and searchable without authentication; never put a value, or
anything you would not show a collaborator, in a description.

### Project state

`kanban_*` (board: backlog / todo / in_progress / done), `mindmap_*` (idea tree,
linkable to tasks), `schedule_*` (recurring project tasks), `media_*` (files
attached to tasks or nodes).

These are scoped to the current project and are what the user sees in the UI —
shared state, not scratch space. Read before writing (`kanban_list_column` and
`mindmap_search` are the cheap reads; `kanban_list` and `mindmap_list` can be
large). The mindmap view is partial: unscoped and other-project nodes are
invisible, so "not found" may mean "not linked to this project" — say that rather
than concluding it does not exist.

### Worktrees

`worktree_list`, `worktree_create { branch, from? }`, `worktree_remove { path, delete_branch? }` — the project's git
worktrees. Each opens in Crundi like a project (alias `<project>@<id>`, its own chats, terminals, Files, Git and
services); Kanban, the mind map, schedules, media, widgets and secrets stay the project's. **Make or remove one only
when the person asked for parallel work in a worktree**, never on your own for a task (as with branches: no
per-task branches unasked). `worktree_create` makes it in `~/crundi-project-worktrees/<project>/<name>`.
`worktree_remove` refuses, with the reason, the project itself, a locked one, a factory run's, a collaborator's or
a PC chat's, one where a chat, terminal or service runs, and the one this chat runs in; with anything that would
be lost (uncommitted or untracked files, ignored files such as `.env`, commits only it holds) it refuses and lists
them: tell the person, who removes it from its menu in Crundi. It deletes a branch only when merged.

### Platform-limited tools

`capture_window` / `capture_display` / `list_windows` need a desktop host. On a headless server they return a graceful
error. See the availability table in `reference/mcp-tools.md` before reaching for
them.

### Other

`get_usage` — the account's real 5-hour and weekly limit utilisation.
`syntax_check { files }` — fast parse of files you just wrote, any language.
`list_forwards`, `list_services` — check state before changing it.

There are no terminal tools: run commands with your own shell (`Bash`), and
register anything long-lived as a service.

## Building, testing and shipping a project here

Full loop, with the platform differences called out:
`reference/developing-on-crundi.md`. The shape of it:

1. **Anything long-running becomes a service.** `register_service` survives the
   chat and the user can manage it; a backgrounded command in a Bash call does
   not. Check `get_service_logs` before calling it up — a crash on boot still
   counts as "started".
2. **If it listens on a port, take one that is safe.** Check it is free first,
   pick 4000–9999 avoiding Crundi's own, and bind `127.0.0.1`.
3. **Open it yourself without a forward.** A drawer tab on the server's network
   (or `on: "server"`) reaches `http://127.0.0.1:<port>` as it is. Add a forward
   (`add_forward`: a stable URL on the server's certificate, private by default)
   only when the user wants a link to open themselves, or asks to test through
   their own network.
4. **Test what actually runs**, with the project's own tests or checks. If it has
   a web interface, also open it in the browser drawer (or `on: "server"`) and
   read `browser_console`: a silent error looks exactly like a styling problem.
5. **Show, don't describe.** The user is often on a phone and cannot see your
   terminal; `send_photo_to_user` with a screenshot settles a visual question in
   one round trip.
6. **Clean up.** Stop and delete services you created for the work, remove
   forwards, close browser instances.

For credentials at deploy time, use `secret_run` — never paste a token into a
file, a command you echo, a commit, or a service definition.

## Maintaining this skill

This skill ships with Crundi and is **overwritten on every install**, on both
platforms. Edit the copy in the Crundi repository's `skills/` directory, never
the installed copy, and keep it generic — no hostnames, domains, usernames,
project names, secret names or addresses.
