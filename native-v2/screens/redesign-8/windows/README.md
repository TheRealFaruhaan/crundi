# The Windows check (redesign-8-gpu.md, done-when 6)

24 Dec, round 11, Android developer 2, by `tools/win-check.mjs` through
`tools/pc-win.sh`. Build: CI run 51625358571 (commit 789e323a), artifact
crundi-v2-windows-x86_64. VM: Windows 11 Enterprise LTSC 10.0.26100, the
GPU "Microsoft Basic Render Driver" (Direct3D 11.1). Stub server on the PC,
invented data only. Each picture is the VM's whole screen, grabbed in its
desktop session; the keys were real key presses (SendKeys), not the driver.

| Step | Works | Picture | Seen |
|---|---|---|---|
| The app starts and shows the sign-in page | yes | 1-sign-in | the Server step |
| It signs in to the stub server | yes | 2-login, 3-signed-in | signed in, the project open, online |
| The top bar: window buttons and tabs | yes (see note) | 4-top-bar | Minimize, Maximize, Close found; the tabs drawn |
| A chat with text, typed with real keys | yes | 5-chat | the window came to the front; the reply came |
| A terminal, typed with real keys | yes | 6-terminal | the shell ran the typed line |
| Cru opens and closes | yes | 7-cru-open | opened, closed (no voice on the stub: Unavailable) |
| A page in the browser drawer | drawn; frame count 0 | 8-drawer | mode gpu, why "the check passed on Microsoft Basic Render Driver" |
| A widget | yes | 9-widget | task-progress Ready, loaded, on screen |
| The PIN lock on and off | yes | 10-lock-on, 11-lock-off | off by the PIN typed with real keys |
| Quitting ends every process | yes | (screen not kept) | crundi-v2 and six crundi-browser-host, none left 30 s after Quit; the log ends "exit 0" |

Notes: the tabs are drawn (4-top-bar) but the script could not find Git and
Files there: this build (789e323a) is from before the tabs had find marks
(d3f26160). The drawer's page is on screen in the GPU mode, but the drawer
tab's frame count (`drawer.tabs[].frames`) stayed 0 for 90 s.
