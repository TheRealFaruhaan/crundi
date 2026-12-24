# Redesign 8: no PC feature discontinued

25 Dec, round 12, Android developer 2. The question for each feature: does
it exist in the native PC client (`native-v2/`), can a person reach it, and
does it work. The list is everything the PC app has that a browser on the
Crundi page does not: section 4 of `redesign-8.md`, `features-that-stay.md`,
the Director's list for this round, and the Electron app itself (`app/`,
read in full for this: its main process, preload, tray, windows, updater,
wizard, drawer, passwords, wake word, locks, worker and homepool node).
`native-v2/PARITY-ELECTRON.md` is the line-by-line map of the Electron code
to the native code; this table is the short answer, checked again on the
joined tree.

How it was checked, on a build of the joined tree (cb3b2f14, then this
round's fixes on top):

- **Driven**: a suite clicked and typed it in the real client, under Xvfb,
  against a fresh test server, and the check passed. The suite is named
  (`desktop.mjs` and `electron.mjs` parts, and the others), with the words
  of the check where it helps.
- **Read**: no suite reaches it (or only on Windows); the code was read and
  the place is named.

"Changed" means it works but not as in Electron, said how. Nothing in the
list is missing now; what was missing and small is fixed in this round and
marked **Fixed**.

## The window and the tray

| Feature | Where it is now | How it was checked | Missing or changed |
| --- | --- | --- | --- |
| A window without the system's frame; its own Minimize, Maximize, Close in the top bar; the window dragged by the top bar; a double click on the top bar maximises | `shell/src/top.rs`, `winctl.rs`, `views.rs`; `app/src/main.rs` (no title bar) | Driven: `electron.mjs` window ("a click on Minimize asks to iconify", "…Maximize…", "a double-click on the top bar zooms the same way") | None |
| Closing hides the window to the tray; the app goes on | `desktop/src/tray.rs`, `ctx.rs` `hide_window` | Driven: `desktop.mjs` tray ("× hides the window to the tray") | None |
| One copy at a time: a second launch shows the first | `shell/src/lifecycle.rs` `claim` | Driven: `electron.mjs` lifecycle ("single instance") | None |
| Brought to the front when something needs him (on Linux held on top 300 ms, GNOME's workaround) | `desktop/src/ctx.rs` `raise`, `kidlock.rs` | Driven: `electron.mjs` gaps | None |
| The tray: its icon and "Crundi — Running/Stopped/Starting…/Error"; the menu: Open, Lock (visible) Ctrl+Shift+L, Lock (full) Super+Shift+L, Kid mode, Server…, Start or Stop, Listen for "Hey Cru" while plugged in (with "Train it first…"), Check for Updates… or Restart to Install Update, Quit; Stop and Quit off while locked | `desktop/src/tray.rs` | Driven: `desktop.mjs` tray; `electron.mjs` local (the tray at each status) | None |
| Start with the system (Linux autostart entry, Windows Run key, macOS login item), from Settings › This PC and the wizard | `shell/src/lifecycle.rs` | Driven: `electron.mjs` lifecycle and local ("first-run consent: launch at startup") | None |

## The all-in-one's own server

| Feature | Where it is now | How it was checked | Missing or changed |
| --- | --- | --- | --- |
| Starts its bundled server (its Node, the login shell's PATH, `--dev`), signs in with its key | `desktop/src/local/server.rs`, `local/mod.rs` | Driven: `electron.mjs` local ("startBot's environment", "the PATH as serverPath builds it") | None |
| The status screen: the dot and status, the live log, Start, Restart, Stop, and where the log file is | `shell/src/local_ui.rs` | Driven: `electron.mjs` local ("Start (the status screen)", "…under its log, "Log file:"…") | **Fixed**: the "Log file: …" line under the log was missing |
| A crash: "Process crashed — check logs above. Click Start to retry."; a restart the server asks for (restoring a backup) | `desktop/src/local/mod.rs` | Driven: `electron.mjs` local | None |
| Stop and Quit end the server and its whole process tree | `local/server.rs` `stop_blocking`, `kill_tree` | Driven: `electron.mjs` local ("Quit: no process left behind") | None |
| `crundi.log`, kept short | `shell/src/lifecycle.rs` | Driven: `electron.mjs` lifecycle | None |
| The first-run wizard, seven steps: Telegram token, username, projects folder (Single or Multiple, Browse), Cloudflare (Skip), Telegram login, locked-screen capture, updates and startup; "Restore from a backup" | `shell/src/local_ui.rs` | Driven: `electron.mjs` local (every step, Skip, Back, the alerts, restore) | **Fixed**: step 6 was words only. On Windows it now says whether the DisconnectRDP task is made and offers "Set up now (requires admin)", "Waiting for Windows admin prompt…", "Configured" or "Setup didn't complete", as Electron. Driven on Linux with a stand-in for the task (`CRUNDI_TEST_RDP`, only with the test driver); the real task is made on Windows only, not run here |
| Electron's settings taken over once (device id, drawer history, update settings, server choice, wake word) | `desktop/src/local/mod.rs` `import_from` | Driven: `electron.mjs` local | Changed: Electron's own "Found a previous config" pre-fill (from the older "Claude Telegram Bot" app's folder) is not there; PARITY-ELECTRON.md judged it not needed, as Electron's settings themselves are taken over |
| The server choice: "Run a server on this machine" or "Connect to a server"; the sign-in page's server step; Tray › Server… | `shell/src/signin.rs`, `desktop/src/tray.rs` | Driven: `desktop.mjs` tray; `electron.mjs` local | None |

## Updates

| Feature | Where it is now | How it was checked | Missing or changed |
| --- | --- | --- | --- |
| The updater: GitHub releases, Production or Dev, "Update available" and "ready to install", the download checked, the Linux install (sudo, then pkexec, then "No password prompt?" with a terminal) | `desktop/src/updater.rs` | Driven: `electron.mjs` updates and install | None |
| Settings › This PC › App: the version with Check, the release channel, "Look for updates by itself", "Start with …" | `operations/src/settings/device.rs` | Driven: `electron.mjs` updates ("Settings says it is ready") | None |
| The update mark on Settings; the "client too old" cover with Install update, Switch to dev builds, Check | `operations/src/settings/mod.rs`, `shell/src/notices.rs` | Read (and photographed in `around-shots.mjs`; no check clicks it) | None |
| "Trial" | | Read | Electron has no trial or licence. Trying a newer build is the Dev channel (above) and "Switch to dev builds"; the owner's trial findings are `electron.mjs` trial, driven |

## This PC for the server

| Feature | Where it is now | How it was checked | Missing or changed |
| --- | --- | --- | --- |
| This PC as the server's native host: registered with its name and abilities, the server told when it comes to the front, notifications and browser calls from a server elsewhere | `desktop/src/host.rs` | Driven: `desktop.mjs` host; `electron.mjs` gaps | None |
| Desktop notifications; a click opens that chat (or factory run); a job on this PC notified; the window to the front when Cru needs him | `desktop/src/notify.rs`, `local/worker.rs`, `cru.rs` | Driven: `electron.mjs` gaps (the notification and its click). Read: the job notifications | None |
| This PC as a worker: Settings › This PC › "Use this PC as a worker", the work folder, its state | `desktop/src/local/mod.rs`, `local/worker.rs` | Driven: `electron.mjs` local (it joins, its key kept, switched off). Its program running was not seen here: the packed `crundi-worker` on this PC is too old (below) | None in the client |
| This PC as a homepool node: Homepool's "This PC" card ("Share this PC's connection", or "This PC runs the server…"), its state, the switch, Show its activity, Move to…, Stop sharing… | `operations/src/homepool/this_pc.rs`, `desktop/src/homepool.rs` | Driven: `desktop.mjs` node; `electron.mjs` gaps (the public IP) | None |

## The browser

| Feature | Where it is now | How it was checked | Missing or changed |
| --- | --- | --- | --- |
| The drawer: tabs, New tab, close, Back, Forward, Reload, the address with search and history, hide (pages go on), close all, left or right, the divider dragged (a double click puts it back), 12 tabs a project | `desktop/src/ui.rs`, `drawer.rs`, `shell/src/views.rs` | Driven: `desktop.mjs` drawer. Read: the divider's double click | Changed: no Stop button; the web's drawer never had one either (Electron's main process could stop, its page never asked) |
| Sleeping tabs after 5 minutes, unloaded after an hour | `desktop/src/drawer.rs` | Driven: `desktop.mjs` unload | None |
| DevTools | `desktop/src/drawer.rs`, the browser host | Driven: `electron.mjs` gaps ("a click on DevTools asks the browser host…") | None |
| History and its search; Clear browsing data (every site or one, history, cookies, cache, saved passwords) | `desktop/src/panels/history.rs`, `panels/clear.rs` | Driven: `desktop.mjs` drawer | None |
| Device sizes (the presets, Custom, touch, a phone's user agent) | `desktop/src/drawer.rs` | Driven: `desktop.mjs` drawer and host | None |
| Networks: This PC, Server, the homepool networks; "Homepool for this browser" (the PC browser key) | `desktop/src/drawer.rs`, `webview/src/net.rs`, `hpdrawer.rs`, `panels/homepool.rs` | Driven: `desktop.mjs` networks and drawer | None |
| Annotate: pick, a pin with a note, a box, freehand; the chat to send to, Cru among them; as words or as a picture | `desktop/src/panels/annotate.rs` | Driven: `desktop.mjs` drawer and host | None |
| Chats use the drawer's tabs (every browser tool on `drawer:<tab>`), Claude's cursor drawn where it points | `desktop/src/host.rs`, `pointer.rs` | Driven: `desktop.mjs` host. Read: the cursor | None |
| Saved passwords and filling them: kept in the system's keyring, Save / Never / Not now (the PIN set first), Fill, the Saved passwords panel (Show with the PIN, Delete, the never list), never shown to a chat | `desktop/src/passwords.rs`, `pwstore.rs`, `panels/passwords.rs` | Driven: `desktop.mjs` passwords | None |
| Hidden browsers for chats' browser tools (at most 20); the Browsers tab: Go to, Screenshot, Open in the drawer | `desktop/src/host.rs`, `browsers.rs` | Driven: `desktop.mjs` host and browsers. Read: Open in the drawer | None |
| Downloads into a folder: each download asks where, the dialog opening in Downloads (a drawer tab's, and Files' Download, PC builder 2's shared one) | `desktop/src/downloads.rs`, `shell/src/downloads.rs` | Driven: `electron.mjs` gaps ("saved where the dialog said"); `workspace/downloads.mjs` | None: the folder is chosen in the dialog each time, as in Electron (it had no fixed folder either) |
| Pages drawn on the GPU or by the processor | `webview/`, `browser-host/`, `vendor/gpui*` (PATCH.md (h)) | Driven on Linux, both modes. Windows: seen drawing in the GPU mode in the owner's VM (round 11) | Open: on Windows the drawer tab's frame count stayed 0 while its page was on screen (below) |

## Voice

| Feature | Where it is now | How it was checked | Missing or changed |
| --- | --- | --- | --- |
| Push to talk, Ctrl+Space by default, changed in Settings › Voice | `shell/src/ptt.rs`, `operations/src/settings/voice.rs` | Driven: `desktop.mjs` cru ("Ctrl+Space still opens Cru's push to talk") | None |
| "Hey Cru": listening on this PC while plugged in, its states ("Paused: on battery", "Listening"…), only the owner's voice, the training (five takes, Train again, Forget the training), the tray's check item | `desktop/src/wake/` | Driven: `desktop.mjs` wake and tray; `electron.mjs` voice (your voice) | None |

## The locks

| Feature | Where it is now | How it was checked | Missing or changed |
| --- | --- | --- | --- |
| The kid screen locks the whole PC: full screen and on top, its watchdog, keys swallowed, the desktop's shortcuts off on Linux (GNOME, KDE), the Windows key filter and touchpad gestures | `desktop/src/ctx.rs`, `kidlock.rs` | Driven: `desktop.mjs` kid; `electron.mjs` gaps and trial. The Windows parts by unit tests in Windows CI | None |
| The PC lock over the screen: Lock (visible) and Lock (full), Ctrl+Shift+L and Super+Shift+L system-wide, auto lock after idle or when the system locks, Settings › PIN and PC lock | `desktop/src/pclock.rs`, `hotkeys.rs`, `idle.rs`, `operations/src/settings/pin.rs` | Driven: `desktop.mjs` lock and pin; `electron.mjs` lifecycle (the system-wide keys, real key presses) | None |
| Cru over the lock: no chat view, no chat or attach button | `desktop/src/cru_ui.rs` | Driven: `desktop.mjs` lock; photographed beside the web (`cru-over-lock`) | **Fixed**: the chat button and the chat view still showed (PC builder 2 hid Attach in round 10) |
| Floating Cru over the page's dialogs, menus, pictures and the usage window, under a toast; Esc in her closes her alone and the keys go back to the dialog (the web's, joined at f572d1b4) | `desktop/src/lib.rs` `layer_at`, `cru_ui.rs`, `widgets/src/toast.rs` | Driven: `desktop.mjs` cru ("Esc in her closes her alone", "…the dialog stays", "…Esc closes it") | **Fixed**: a toast was under her (both on one layer); her rings closed her before opening the usage window, now it opens over her and she stays |
| Full view and Normal view: "Normal view" in her header with its icon, the keys moving between the two | `desktop/src/cru_ui.rs`, `widgets` `small_ico_button` | Driven: `desktop.mjs` cruscreen ("Tab reaches Full view", "…Enter: the full view, the keys on Normal view") | **Fixed**: Normal view had no icon, Full view had another one (maximize-2), and the keys stayed where they were |
| Cru's conversation when it opens | `desktop/src/cru.rs` `with_live` | Driven: `desktop.mjs` cru ("…his words, the line, the answer"); a unit test | **Fixed**: what was said while the history loaded was lost when it came (the check failed now and then); kept, as the web's |

## Panes, drops and the rest

| Feature | Where it is now | How it was checked | Missing or changed |
| --- | --- | --- | --- |
| A pane dragged by its header | `workbench/src/head.rs` | Driven: `workbench.mjs` | None |
| A double click on a pane's header maximises it | `workbench/src/head.rs` (`HeadAct::Maximize`) | Read | None |
| Text size by pane, kept (A−, A+, Reset) | terminals `workspace/src/terms.rs`; chats `chat/src/store.rs` | Driven: `workspace.mjs` (a terminal's A+); `chat-composer.mjs` (a chat's Aa: "…A+: 14 px, kept for the chat", "…Reset: 13 px again") | **Fixed**: a chat's size was lost at a restart, new chats did not start at the last size, and its header showed no "13 px"; now as the web (9 to 24 px, kept with the terminals') |
| A file dropped on a chat or a terminal: its own path on the same machine, else uploaded | `workspace/src/terms.rs`, `chat/src/composer/attach.rs`, `chat/src/pane.rs` | Driven: `workspace.mjs`, `chat-composer.mjs` | None |
| A Kanban card, a mind map idea, a file row or a Git file dropped on a chat, a terminal or Cru | `widgets/src/ref_drag.rs` and each list | Driven: `planning.mjs` drops | None |
| Pasting into a terminal: copied files as their paths, a picture as a saved file | `workspace/src/terms.rs` | Driven: `workspace.mjs` (a picture). Read: copied files | Changed: the picture is saved by the server and its path typed in (it works with a server elsewhere too), not as a temporary file on this PC |
| A link that opens a window goes to the system browser ("Open in browser"); a drawer page's pop-up becomes a tab | `webview/src/frames.rs`, `chat/src/log/copy.rs`, `desktop/src/drawer.rs` | Driven: `chat-log.mjs`, `desktop.mjs` drawer | None |
| Unsaved text in the editor kept and back when the file opens again | `workspace/src/wins/edit.rs` | Read (unit tests) | None |
| Provider sign-in in the system browser, with its code | `shell/src/session.rs`, `signin.rs` | Driven: `around.mjs` | None |
| Windows' locked-screen capture (DisconnectRDP): its status and setup | `desktop/src/rpa.rs` | Driven: `electron.mjs` gaps (elsewhere: nothing to set up), local (wizard step 6, the stand-in) | See the wizard above |

## What stays open, and whose

- **The drawer tab's frame count on Windows** (GPU path, Android developer 2):
  in the VM the page was on screen in the GPU mode and the tab's count of
  frames stayed 0. Every path that takes a frame hands it to its owner in
  both modes (`page::take` → `client::painted` → the panel's count), and on
  Linux both modes count (`host.mjs`, now also comparing the panel's count
  with the page texture's). The cause was not found by reading; the client
  now logs, once a view, any frame that reaches no owner and why, and the
  Windows check prints both counts, so the next VM start says which way it
  went. No VM start this round (the Director's word).
- **Electron's "Found a previous config" pre-fill** (the older "Claude Telegram
  Bot" app's folder): not ported, as PARITY-ELECTRON.md decided; Electron's own
  settings are taken over. The Director's to keep or drop.
- **Cru's keyboard socket does not reconnect** after it fails to connect or
  closes. The web's does not either, so the clients match; a fix belongs to
  both (the web's builder and Android developer 2).
- **Read, not driven**: a double click on a pane's header, the divider's
  double click, "Open in the drawer", Claude's cursor in the drawer, copied
  files pasted into a terminal, the update mark and the "client too old"
  cover, a job's notification. Each is a small driver check to add, by the
  owner of its screen.
- **Two suite checks failing on the joined tree, not from this list**:
  `desktop.mjs` inbox, "…redrawing the inbox's views alone" (the top bar's
  `widget-chips` leaf redraws with the top bar, which the check does not
  allow: the check or the leaf, PC builder 2 with the native client
  developer); `electron.mjs` local, the worker's two checks (the packed
  `crundi-worker` in `~/.cache/crundi-pack` is from 23 Nov, older than
  `--kind native` and the key by the environment, and stops with exit 64:
  a fresh `package/check.sh` build, not a client fault).
- **The PC lock beside the web's** (seen in the `cru-over-lock` pair): the
  web's PIN box is a secret field with a show/hide eye, the PC's pad box has
  none; the web always shows "Say Hey Cru to talk to Cru" under the pad, the
  PC only while Hey Cru listens on this PC. Changing the shared PIN pad (the
  lock, its strip and the kid screen): the Director's to give, Android
  developer 2 can take it.
- **The web's half of the Cru pictures over a dialog** is from before
  f572d1b4 (Cru dimmed under the dialog's scrim); the native half is retaken
  with her over it. The web's `cru-over-dialog` wants retaking on the joined
  tree (the web's builder).
