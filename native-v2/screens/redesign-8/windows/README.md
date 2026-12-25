# The Windows check (redesign-8-gpu.md, done-when 6)

25 Dec, round 13, Android developer 2, by `tools/win-check.mjs` through
`tools/pc-win.sh` (one VM start, about 16 minutes with the waits for the
build lock). Build: CI run 51684928531 (commit 2fbe0ad9), artifact
crundi-v2-windows-x86_64. VM: Windows 11 Enterprise LTSC 10.0.26100, the
GPU "Microsoft Basic Render Driver" (Direct3D 11.1). Stub server on the PC,
invented data only. Each picture is the VM's whole screen, grabbed in its
desktop session; the keys were real key presses (SendKeys), not the driver.
(Round 11's, 24 Dec, build 789e323a, are in git history.)

| Step | Works | Picture | Seen |
|---|---|---|---|
| The app starts and shows the sign-in page | yes | 1-sign-in | the Server step |
| It signs in to the stub server | yes | 2-login, 3-signed-in | signed in, the project open, online |
| The top bar: window buttons and tabs | yes | 4-top-bar | Minimize, Maximize, Close, Workbench, Git, Files found |
| A chat with text, typed with real keys | yes | 5-chat | the window came to the front; the reply came |
| A terminal, typed with real keys | yes | 6-terminal | the shell ran the typed line |
| Cru opens and closes | yes | 7-cru-open | opened, closed |
| A page in the browser drawer | drawn, but the client never heard of it | 8-drawer | mode gpu, why "the check passed on Microsoft Basic Render Driver"; see below |
| A widget | yes | 9-widget | task-progress Ready, loaded, on screen |
| The PIN lock on and off | yes | 10-lock-on, 11-lock-off | off by the PIN typed with real keys |
| Quitting ends every process | yes | (screen not kept) | crundi-v2 and six crundi-browser-host, none left 30 s after Quit; the log ends "exit 0" |

The drawer's page (round 12's diagnostics read): the picture shows the page
drawn, its title in the tab, yet for the 90 s the check waited the client's
own state for that tab stayed as at its start: no title, still loading, 0
frames counted by the panel and 0 taken by its page texture, 0 imports, no
lost or refused frame, the host up (1 start, 0 crashes). Its log has one
line on it, "[browser] view 1 hidden (no frames until shown)" (the panel,
not marked shown by a view within 500 ms, hidden in the host), and never
"shown"; no frame reached the client to be refused (the round 12 log line
for a frame with no owner never came). In the GPU mode the host writes the
page into the shared texture itself, so the window shows it whenever it
draws; the title, the load's end, the frames and the view's "shown" all
come through the client's pump, which on Windows did not run for them. So
the frame count of round 11 is not a count fault: the host's messages for
the drawer tab are not taken in on Windows (their wake: `webview::wake`, the
desktop area's pump task, GPUI's Windows dispatcher).

Round 14 (Android developer 2) read this again. When the drawer's page view
takes a panel, it logs "shown" at once, and the tab strip is copied in the
same pump. So the picture's drawer (the title, the load ended) is not the
state the driver read just before, and it is not the state the log shows.
The picture may be another window: the taskbar shows two running Crundi
buttons from the sign-in on (1-sign-in), and the Quit step listed only
`crundi-v2` and `crundi-browser-host`. The next start's report adds:
- every visible window with its process, at the sign-in and at the drawer;
- every Crundi-like process, in any session;
- a 5 s timeline of each hop of the host's messages to the tab;
- the tab read again after the picture.

The hops are explained in redesign-8-gpu.md, round 14.
