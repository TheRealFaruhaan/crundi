# The Windows check (redesign-8-gpu.md, done-when 6; redesign-8-windows.md 4.2)

25 Dec, round 15, Android developer 2, by `tools/win-check.mjs` through
`tools/pc-win.sh` (one VM start, 21.6 minutes with the wait for the build
lock, the script's own memory 87 MB). Build: CI run 51733035198 (commit
15d17299), artifact crundi-v2-windows-x86_64. VM: Windows 11 Enterprise LTSC
10.0.26100, the GPU "Microsoft Basic Render Driver" (Direct3D 11.1). Stub
server on the PC, invented data only. The keys and the mouse were real input
in the VM's desktop session (SendKeys, SetCursorPos and mouse_event), not
the driver, unless the table says so.

**Every picture is our client's own window, taken by its handle**
(PrintWindow), not the screen's top. Another Crundi runs in the VM: the
owner's, installed at `C:\Users\agent\AppData\Local\Programs\crundi\crundi.exe`,
with its own window and server. It is the second Crundi button on the taskbar
(`8-drawer-screen.png`, the whole screen at the same moment). The check finds
our window by process id and the path it started from
(`C:\Users\agent\crundi-wincheck\app\crundi-v2.exe`, pid 6360 in this start)
and leaves the other alone. (Rounds 11 and 13 took the whole screen; their
pictures are in git history.)

| Step | Works | Picture | Seen |
|---|---|---|---|
| The app starts and shows the sign-in page | yes | 1-sign-in | the Server step |
| It signs in to the stub server | yes | 2-login, 3-signed-in | signed in, the project open, online |
| The top bar: window buttons and tabs | yes | 4-top-bar | Minimize, Maximize, Close, Workbench, Git, Files found |
| A chat with text, typed with real keys | yes | 5-chat | our window in front; the reply came |
| A terminal, typed with real keys | yes | 6-terminal | the shell ran the typed line |
| Cru opens and closes | yes | 7-cru-open | opened, closed |
| A page in the browser drawer | yes, late (see below) | 8-drawer, 8-drawer-screen | mode gpu, "the check passed on Microsoft Basic Render Driver"; the host up after about 75 s |
| A widget | yes | 9-widget | task-progress Ready, loaded, on screen |
| A panel out by its "…" row, "Open in its own window" | yes | 12-panel-window | its own window, titled "Test chat, Demo", 415x664 |
| …a real press in it and real keys | no (the script's: see below) | | |
| …moved by its header (a real drag) | yes | 13-panel-moved | +160, +90 on the screen, the same in the driver's bounds |
| …back by × (a real press) | yes | | back in its leaf |
| …out by a drag let go outside | yes, by the driver's pointer | | our main window fills the screen, so no real point is outside it |
| …back by its icon (a real drag) | not tried (the script's) | | the window had opened over the whole screen, -8,-4 1296x808, and the script looked for a leaf clear of it |
| The PIN lock with a panel out | yes | 14-locked-one-out | the panel window closed at once; none of ours on the screen |
| …unlocked with the PIN typed with real keys | yes | 15-panel-back-after-lock | it came back |
| …idle for 5 s | **no** (a finding) | | see below |
| The PIN lock on and off | yes | 10-lock-on, 11-lock-off | off by the PIN typed with real keys |
| Quitting ends every process | yes | | crundi-v2 and the browser host's processes, none left 30 s after Quit; the log ends "exit 0" |

**The drawer's page.** Every hop worked (the counters of round 14). The
check's 5 s timeline shows nothing from the browser host for the first 70 s
(it was still starting), Mode and Ready at about 73 s, the page's first
message taken at 83 s, more at 89 s. The 90 s ran out while the page was
still loading; 25 s later the tab had its title, the load ended, and 3 frames
were sent, 2 counted, 3 drawn. So the host's first start in the VM takes
about 75 s (WARP, no GPU, a build just copied there; Windows' first look at a
new `libcef.dll` is the likely part, not proven). Rounds 11 and 13 read the
same thing, with a picture taken later than the state. The check now waits
for the host to be up (up to 240 s), and gives the page 90 s from then.

**The misses that were the script's** (mended in `win-check.mjs`, for the
next start):
- The press for typing fell on the composer's model picker, under its text line.
- The 90 s for the page started before the host was up.
- The icon's drag back looked for a leaf clear of the panel window.

A second start, allowed for these, was tried twice in this round. The PC
stayed under the 9 GB free that `pc-win.sh` waits for, through both
20-minute waits, so the VM was never started.

Seen beside them (for the panel windows' owner): with the driver's pointer
let go at x = -30, the panel window opened at -8,-4 and 1296x808, over the
whole screen. Its log also has, during the panel steps, "dispatching input
for window WindowId(1v1): RefCell already borrowed … crates\app\src\main.rs:127"
(input that came while the driver's command held the app), and two
"window not found" for a closed panel window.

Mended in round 16 (to be seen at the next start):
- The size and place: a window opened at a point is put on the screen that
  point is on (else the nearest), at the panel's own size (no larger than
  that screen), moved until it is wholly on it, and that screen is named to
  the system (`panel_windows::fit`, `workbench/src/window.rs`). GPUI on
  Windows gives the default place, the whole screen, to a window whose
  middle is on no screen or on another than the one named, which is what
  -8,-4 1296x808 was. `windows.mjs` checks it after the drag let go at -30.
Not mended (round 16 stopped first), found:
- The borrowed app: not the driver's alone. GPUI's Windows layer sends a
  modifiers report from inside a window's activation message
  (`vendor/gpui-windows/src/events.rs`, `handle_activate_msg`), and a window
  is activated while the app opens, closes or raises another one with the
  app held: a person's drag out, × on a panel window and the lock do that
  too. What is lost is that report (modifiers held across the switch), not
  a press or a key. The mend: send it from the task that already reports
  the active state, after the message.
- "Window not found": that active-state task runs after a closed window was
  let go. The mend: drop the window's activation and input callbacks in
  `WindowsWindow::drop`, as its visibility callback already is. The two
  "Invalid window handle" lines beside them are not explained yet.

**Idle (a blocking finding).** After the lock, the panel window was given
30 s to settle and still drew about once in 1.5 s, the main window about
twice a second, while the pump did not run. On Linux, the same steps without
the seeded Task progress widget draw nothing. With it, the widget re-renders
about every 2 s with nothing changing, and with it the whole workbench, every
panel frame and the panel window (redesign-8-gpu.md, round 15).
